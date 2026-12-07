package handlers

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/rs/zerolog"

	"github.com/allcallall/backend/internal/auth"
	"github.com/allcallall/backend/internal/commerce"
	"github.com/allcallall/backend/internal/contact"
	"github.com/allcallall/backend/internal/metrics"
	"github.com/allcallall/backend/internal/presence"
	"github.com/allcallall/backend/internal/ratelimit"
	"github.com/allcallall/backend/internal/user"
)

// UserHandler 用户相关接口
// UserHandler serves user-focused endpoints.
type UserHandler struct {
	logger   zerolog.Logger
	users    *user.Service
	presence *presence.Manager
	contacts *contact.Service
	commerce *commerce.Service
	limits   *ratelimit.Service
	metrics  metrics.Recorder
	// refreshSessions 吊销刷新会话。改密码后必须吊销全部会话：否则被盗的
	// refresh cookie 在密码修改后仍能无限续期，密码轮换失去隔离作用。
	refreshSessions RefreshSessionRevoker
	// presenceAuthorizer restricts /presence queries to self, contacts, and
	// co-organization members when wired.
	presenceAuthorizer PresenceAuthorizer
}

// PresenceAuthorizer returns the set of lowercased emails that requesterID is
// authorized to query presence for (typically contacts and co-org members).
type PresenceAuthorizer func(ctx context.Context, requesterID uint64, requestedEmails []string) (map[string]bool, error)

// maxPresenceQueryEmails caps the number of emails in a single /presence query
// to prevent Redis MGET amplification.
const maxPresenceQueryEmails = 50

// RefreshSessionRevoker 是 UserHandler/CommercialHandler 需要的最小吊销
// 接口，便于测试注入，也避免 handler 直接依赖 auth 包完整服务。
type RefreshSessionRevoker interface {
	RevokeAllForUser(ctx context.Context, userID uint64, now time.Time) (int, error)
}

type UserHandlerOptions struct {
	Commerce *commerce.Service
	Limits   *ratelimit.Service
	Metrics  metrics.Recorder
	// RefreshSessions 可为 nil（如未启用会话服务的部署）；为 nil 时改密
	// 码不吊销会话，但登录/刷新端点本来也无法使用该服务。
	RefreshSessions    RefreshSessionRevoker
	PresenceAuthorizer PresenceAuthorizer
}

// NewUserHandler 构造函数
// NewUserHandler creates a UserHandler.
func NewUserHandler(
	log zerolog.Logger,
	users *user.Service,
	presence *presence.Manager,
	contacts *contact.Service,
	options ...UserHandlerOptions,
) *UserHandler {
	var opt UserHandlerOptions
	if len(options) > 0 {
		opt = options[0]
	}
	return &UserHandler{
		logger:             log.With().Str("component", "user_handler").Logger(),
		users:              users,
		presence:           presence,
		contacts:           contacts,
		commerce:           opt.Commerce,
		limits:             opt.Limits,
		metrics:            opt.Metrics,
		refreshSessions:    opt.RefreshSessions,
		presenceAuthorizer: opt.PresenceAuthorizer,
	}
}

// RegisterRoutes 注册用户路由
// RegisterRoutes attaches user routes.
func (h *UserHandler) RegisterRoutes(rg *gin.RouterGroup) {
	rg.GET("/me", h.handleMe)
	rg.GET("/search", h.handleSearch)
	rg.GET("/presence", h.handlePresence)
	rg.POST("/presence/state", h.handleSetPresenceState)
	rg.POST("/change-password", h.handleChangePassword)
	rg.POST("/fcm-token", h.handleSaveFCMToken)

	contactsGroup := rg.Group("/contacts")
	contactsGroup.GET("", h.handleListContacts)
	contactsGroup.POST("", h.handleAddContact)
	contactsGroup.DELETE("/:id", h.handleRemoveContact)
}

func (h *UserHandler) handleMe(c *gin.Context) {
	claims, err := auth.GetClaimsFromContext(c)
	if err != nil {
		JSONError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	userModel, err := h.users.GetByID(c.Request.Context(), claims.UserID)
	if err != nil {
		h.logger.Error().Err(err).Uint64("user_id", claims.UserID).Msg("failed to load profile")
		JSONError(c, http.StatusInternalServerError, "failed to load profile")
		return
	}

	JSONSuccess(c, http.StatusOK, gin.H{
		"user": gin.H{
			"id":           userModel.ID,
			"email":        userModel.Email,
			"display_name": userModel.DisplayName,
		},
	})
}

func (h *UserHandler) handleSearch(c *gin.Context) {
	claims, err := auth.GetClaimsFromContext(c)
	if err != nil {
		JSONError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	query := strings.TrimSpace(c.Query("q"))
	if query == "" {
		JSONSuccess(c, http.StatusOK, gin.H{"results": []userDTO{}})
		return
	}
	if h.limits != nil {
		allowed, retryAfter, err := h.limits.Allow(c.Request.Context(), "user-search:"+strconv.FormatUint(claims.UserID, 10), 60, time.Hour)
		if err != nil {
			h.logger.Error().Err(err).Msg("search rate limit failed")
			JSONError(c, http.StatusInternalServerError, "failed to search users")
			return
		}
		if !allowed {
			if h.metrics != nil {
				h.metrics.Inc("user_search_rate_limit_total")
			}
			c.Header("Retry-After", strconv.FormatInt(retryAfter, 10))
			JSONError(c, http.StatusTooManyRequests, "too many search requests")
			return
		}
	}

	results, err := h.users.SearchByEmail(c.Request.Context(), query, 10)
	if err != nil {
		h.logger.Error().Err(err).Msg("search users failed")
		JSONError(c, http.StatusInternalServerError, "failed to search users")
		return
	}

	var candidateIDs []uint64
	if h.commerce != nil {
		for _, u := range results {
			if u.Email != claims.Email {
				candidateIDs = append(candidateIDs, u.ID)
			}
		}
	}
	var blockedIDs map[uint64]bool
	if h.commerce != nil && len(candidateIDs) > 0 {
		var blockErr error
		blockedIDs, blockErr = h.commerce.BlockedUserIDs(c.Request.Context(), claims.UserID, candidateIDs)
		if blockErr != nil {
			h.logger.Error().Err(blockErr).Msg("search block lookup failed")
			JSONError(c, http.StatusInternalServerError, "failed to search users")
			return
		}
	}

	response := make([]userDTO, 0, len(results))
	for _, u := range results {
		// 不返回自己
		if u.Email == claims.Email {
			continue
		}
		if blockedIDs[u.ID] {
			continue
		}
		response = append(response, userDTO{
			ID:          u.ID,
			Email:       u.Email,
			DisplayName: u.DisplayName,
		})
	}

	JSONSuccess(c, http.StatusOK, gin.H{"results": response})
}

func (h *UserHandler) handlePresence(c *gin.Context) {
	claims, err := auth.GetClaimsFromContext(c)
	if err != nil {
		JSONError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	var emails []string
	raw := strings.TrimSpace(c.Query("emails"))
	if raw == "" {
		emails = []string{claims.Email}
	} else {
		seen := make(map[string]struct{})
		for _, part := range strings.Split(raw, ",") {
			email := strings.TrimSpace(part)
			if email == "" {
				continue
			}
			key := strings.ToLower(email)
			if _, exists := seen[key]; exists {
				continue
			}
			seen[key] = struct{}{}
			emails = append(emails, email)
			if len(emails) > maxPresenceQueryEmails {
				JSONError(c, http.StatusBadRequest, "too many emails requested (max 50)")
				return
			}
		}
		if len(emails) == 0 {
			emails = []string{claims.Email}
		}
	}

	if h.presenceAuthorizer != nil {
		otherEmails := make([]string, 0, len(emails))
		for _, email := range emails {
			if !strings.EqualFold(email, claims.Email) {
				otherEmails = append(otherEmails, strings.ToLower(email))
			}
		}
		if len(otherEmails) > 0 {
			allowed, authErr := h.presenceAuthorizer(c.Request.Context(), claims.UserID, otherEmails)
			if authErr != nil {
				h.logger.Error().Err(authErr).Uint64("user_id", claims.UserID).Msg("failed to authorize presence query")
				JSONError(c, http.StatusInternalServerError, "failed to fetch presence")
				return
			}
			filtered := make([]string, 0, len(emails))
			for _, email := range emails {
				if strings.EqualFold(email, claims.Email) || allowed[strings.ToLower(email)] {
					filtered = append(filtered, email)
				}
			}
			emails = filtered
		}
	}

	if len(emails) == 0 {
		JSONSuccess(c, http.StatusOK, gin.H{"presence": []gin.H{}})
		return
	}

	statuses, err := h.presence.GetStatuses(c.Request.Context(), emails)
	if err != nil {
		h.logger.Error().Err(err).Msg("failed to fetch presence")
		JSONError(c, http.StatusInternalServerError, "failed to fetch presence")
		return
	}

	resp := make([]gin.H, 0, len(statuses))
	for _, email := range emails {
		status := statuses[email]
		resp = append(resp, gin.H{
			"email":          status.Email,
			"state":          string(status.State),
			"online":         status.Online,
			"last_seen":      status.LastSeen,
			"custom_message": status.CustomMessage,
			"devices":        status.Devices,
		})
	}

	JSONSuccess(c, http.StatusOK, gin.H{"presence": resp})
}

type setPresenceStateRequest struct {
	State         string `json:"state" binding:"required"`
	CustomMessage string `json:"custom_message"`
}

// handleSetPresenceState 设置用户主动状态（away/busy/dnd），或清除主动态恢复
// 为设备推导的在线态（online/offline）。
func (h *UserHandler) handleSetPresenceState(c *gin.Context) {
	claims, err := auth.GetClaimsFromContext(c)
	if err != nil {
		JSONError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	var req setPresenceStateRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		JSONBindingError(c, err)
		return
	}

	state := presence.State(req.State)
	switch state {
	case presence.StateBusy, presence.StateAway, presence.StateDND:
		if err := h.presence.SetManualState(c.Request.Context(), claims.Email, state, req.CustomMessage); err != nil {
			JSONServiceError(c, err, "failed to complete the user operation")
			return
		}
	case presence.StateOnline, presence.StateOffline:
		// online/offline are derived from device heartbeats; clearing any manual
		// override lets the connection state take over again.
		if err := h.presence.ClearManualState(c.Request.Context(), claims.Email); err != nil {
			JSONError(c, http.StatusInternalServerError, "failed to clear presence state")
			return
		}
	default:
		JSONError(c, http.StatusBadRequest, "unsupported presence state")
		return
	}

	JSONSuccess(c, http.StatusOK, gin.H{"success": true})
}

type addContactRequest struct {
	Email string `json:"email" binding:"required,email"`
}

type contactProfileDTO struct {
	Company               string `json:"company,omitempty"`
	Role                  string `json:"role,omitempty"`
	Timezone              string `json:"timezone,omitempty"`
	DefaultSourceLang     string `json:"default_source_lang,omitempty"`
	DefaultTargetLang     string `json:"default_target_lang,omitempty"`
	RelationshipStatus    string `json:"relationship_status,omitempty"`
	PreferredContactStart string `json:"preferred_contact_start,omitempty"`
	PreferredContactEnd   string `json:"preferred_contact_end,omitempty"`
	PreferredContactDays  string `json:"preferred_contact_days,omitempty"`
	LastFollowupState     string `json:"last_followup_state,omitempty"`
	Note                  string `json:"note,omitempty"`
}

func (h *UserHandler) handleAddContact(c *gin.Context) {
	claims, err := auth.GetClaimsFromContext(c)
	if err != nil {
		JSONError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	var req addContactRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		JSONBindingError(c, err)
		return
	}

	if err := h.contacts.AddByEmail(c.Request.Context(), claims.UserID, claims.Email, strings.TrimSpace(req.Email)); err != nil {
		switch {
		case errors.Is(err, contact.ErrContactExists):
			JSONError(c, http.StatusConflict, "contact already exists")
		case errors.Is(err, contact.ErrSelfContact):
			JSONError(c, http.StatusBadRequest, "cannot add yourself")
		case errors.Is(err, commerce.ErrUserBlocked):
			JSONErrorWithCode(c, http.StatusForbidden, "USER_BLOCKED", "user is blocked")
		default:
			h.logger.Error().Err(err).Msg("add contact failed")
			JSONError(c, http.StatusInternalServerError, "failed to add contact")
		}
		return
	}

	JSONSuccess(c, http.StatusCreated, gin.H{"success": true})
}

func (h *UserHandler) handleListContacts(c *gin.Context) {
	claims, err := auth.GetClaimsFromContext(c)
	if err != nil {
		JSONError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	contacts, err := h.contacts.ListWithProfiles(c.Request.Context(), claims.UserID)
	if err != nil {
		h.logger.Error().Err(err).Msg("list contacts failed")
		JSONError(c, http.StatusInternalServerError, "failed to list contacts")
		return
	}

	response := make([]gin.H, 0, len(contacts))
	for _, u := range contacts {
		item := gin.H{
			"id":           u.ID,
			"email":        u.Email,
			"display_name": u.DisplayName,
		}
		item["profile"] = contactProfileDTO{
			Company:               u.Company,
			Role:                  u.Role,
			Timezone:              u.Timezone,
			DefaultSourceLang:     u.DefaultSourceLang,
			DefaultTargetLang:     u.DefaultTargetLang,
			RelationshipStatus:    u.RelationshipStatus,
			PreferredContactStart: u.PreferredContactStart,
			PreferredContactEnd:   u.PreferredContactEnd,
			PreferredContactDays:  u.PreferredContactDays,
			LastFollowupState:     u.LastFollowupState,
			Note:                  u.Note,
		}
		response = append(response, item)
	}

	JSONSuccess(c, http.StatusOK, gin.H{"contacts": response})
}

func (h *UserHandler) handleRemoveContact(c *gin.Context) {
	claims, err := auth.GetClaimsFromContext(c)
	if err != nil {
		JSONError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	idParam := c.Param("id")
	contactID, err := strconv.ParseUint(idParam, 10, 64)
	if err != nil {
		JSONError(c, http.StatusBadRequest, "invalid contact id")
		return
	}

	if err := h.contacts.Remove(c.Request.Context(), claims.UserID, contactID); err != nil {
		h.logger.Error().Err(err).Uint64("contact_id", contactID).Msg("remove contact failed")
		JSONError(c, http.StatusInternalServerError, "failed to remove contact")
		return
	}

	JSONSuccess(c, http.StatusOK, gin.H{"success": true})
}

type changePasswordRequest struct {
	OldPassword     string `json:"old_password" binding:"required"`
	NewPassword     string `json:"new_password" binding:"required"`
	ConfirmPassword string `json:"confirm_password" binding:"required"`
}

func (h *UserHandler) handleChangePassword(c *gin.Context) {
	claims, err := auth.GetClaimsFromContext(c)
	if err != nil {
		JSONError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	var req changePasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		JSONBindingError(c, err)
		return
	}

	err = h.users.ChangePassword(c.Request.Context(), claims.UserID, user.ChangePasswordInput{
		OldPassword:     req.OldPassword,
		NewPassword:     req.NewPassword,
		ConfirmPassword: req.ConfirmPassword,
	})

	if err != nil {
		switch {
		case errors.Is(err, user.ErrInvalidCredentials):
			JSONError(c, http.StatusUnauthorized, "invalid old password")
		case errors.Is(err, user.ErrPasswordTooShort):
			JSONError(c, http.StatusBadRequest, "password must be at least 8 characters")
		case errors.Is(err, user.ErrPasswordTooLong):
			JSONError(c, http.StatusBadRequest, "password must be at most 128 characters")
		case errors.Is(err, user.ErrPasswordWeak):
			JSONError(c, http.StatusBadRequest, "password must contain both letters and numbers")
		case errors.Is(err, user.ErrSpecialCharacters):
			JSONError(c, http.StatusBadRequest, "password cannot contain special characters")
		case errors.Is(err, user.ErrPasswordMismatch):
			JSONError(c, http.StatusBadRequest, "new password and confirm password do not match")
		case errors.Is(err, user.ErrPasswordUnchanged):
			JSONError(c, http.StatusBadRequest, "new password must be different from old password")
		case errors.Is(err, user.ErrNotFound):
			JSONError(c, http.StatusNotFound, "user not found")
		default:
			h.logger.Error().Err(err).Msg("change password failed")
			JSONError(c, http.StatusInternalServerError, "failed to change password")
		}
		return
	}

	h.revokeRefreshSessionsAfterPasswordChange(c, claims.UserID)

	JSONSuccess(c, http.StatusOK, gin.H{"message": "password changed successfully"})
}

// revokeRefreshSessionsAfterPasswordChange 吊销该用户全部刷新会话。
//
// 改密码的核心目的之一是把攻击者挡在账户外；如果旧的 refresh cookie
// 仍然有效，它可以在轮转中无限自我续期，密码轮换对已失窃的会话毫无
// 隔离作用。吊销后所有设备需要重新登录——这是安全边界，不是缺陷。
// 吊销失败不回滚密码修改（新密码已生效），只记录错误并让客户端
// 重试登录时自然失败。
func (h *UserHandler) revokeRefreshSessionsAfterPasswordChange(c *gin.Context, userID uint64) {
	if h.refreshSessions == nil {
		return
	}
	revoked, err := h.refreshSessions.RevokeAllForUser(c.Request.Context(), userID, time.Now())
	if err != nil {
		h.logger.Error().Err(err).Uint64("user_id", userID).Msg("revoke sessions after password change failed")
		return
	}
	if h.metrics != nil {
		h.metrics.Inc("password_change_sessions_revoked_total")
	}
	h.logger.Info().Uint64("user_id", userID).Int("revoked", revoked).Msg("revoked refresh sessions after password change")
}

type saveFCMTokenRequest struct {
	FCMToken   string `json:"fcm_token" binding:"required"`
	Provider   string `json:"provider"`
	Platform   string `json:"platform"`
	DeviceName string `json:"device_name"`
	AppVersion string `json:"app_version"`
}

func (h *UserHandler) handleSaveFCMToken(c *gin.Context) {
	claims, err := auth.GetClaimsFromContext(c)
	if err != nil {
		JSONError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	var req saveFCMTokenRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		JSONBindingError(c, err)
		return
	}

	if err := h.users.SavePushRegistration(c.Request.Context(), claims.UserID, user.SavePushRegistrationInput{
		Token:      req.FCMToken,
		Provider:   req.Provider,
		Platform:   req.Platform,
		DeviceName: req.DeviceName,
		AppVersion: req.AppVersion,
	}); err != nil {
		h.logger.Error().Err(err).Uint64("user_id", claims.UserID).Msg("save fcm token failed")
		JSONError(c, http.StatusInternalServerError, "failed to save fcm token")
		return
	}

	h.logger.Info().Uint64("user_id", claims.UserID).Msg("fcm token saved")
	JSONSuccess(c, http.StatusOK, gin.H{"message": "fcm token saved successfully"})
}
