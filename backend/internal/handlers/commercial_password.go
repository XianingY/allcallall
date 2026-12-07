package handlers

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/allcallall/backend/internal/mail"
	"github.com/allcallall/backend/internal/user"
	"github.com/gin-gonic/gin"
)

type passwordResetSendRequest struct {
	Email string `json:"email" binding:"required,email"`
}

func (h *CommercialHandler) handlePasswordResetSend(c *gin.Context) {
	var req passwordResetSendRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		JSONBindingError(c, err)
		return
	}

	if allowed, retryAfter, err := h.rateLimits.Allow(c.Request.Context(), "password-reset-send:"+strings.ToLower(req.Email), 5, 15*time.Minute); err != nil {
		h.logger.Error().Err(err).Msg("rate limit failed")
		JSONError(c, http.StatusInternalServerError, "rate limit failed")
		return
	} else if !allowed {
		c.Header("Retry-After", strconv.FormatInt(retryAfter, 10))
		JSONError(c, http.StatusTooManyRequests, "too many password reset requests, please retry later")
		return
	}

	if _, err := h.users.GetByEmail(c.Request.Context(), req.Email); err != nil {
		JSONSuccess(c, http.StatusOK, gin.H{"message": "if the email exists, a reset code has been sent"})
		return
	}

	if err := h.verify.GenerateAndSendForPurpose(req.Email, mail.PurposePasswordReset); err != nil {
		h.logger.Warn().Err(err).Str("email", req.Email).Msg("send password reset code failed")
		switch {
		case errors.Is(err, mail.ErrEmailTemporarilyBlocked):
			JSONServiceError(c, err, "failed to complete the password operation")
		default:
			JSONError(c, http.StatusInternalServerError, "failed to send password reset code")
		}
		return
	}

	JSONSuccess(c, http.StatusOK, gin.H{"message": "if the email exists, a reset code has been sent"})
}

type passwordResetConfirmRequest struct {
	Email           string `json:"email" binding:"required,email"`
	Code            string `json:"code" binding:"required,len=6,numeric"`
	NewPassword     string `json:"new_password" binding:"required"`
	ConfirmPassword string `json:"confirm_password" binding:"required"`
}

func (h *CommercialHandler) handlePasswordResetConfirm(c *gin.Context) {
	var req passwordResetConfirmRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		JSONBindingError(c, err)
		return
	}
	if req.NewPassword != req.ConfirmPassword {
		JSONError(c, http.StatusBadRequest, "new password and confirm password do not match")
		return
	}

	if allowed, retryAfter, err := h.rateLimits.Allow(c.Request.Context(), "password-reset-confirm:"+strings.ToLower(req.Email), 8, 15*time.Minute); err != nil {
		h.logger.Error().Err(err).Msg("rate limit failed")
		JSONError(c, http.StatusInternalServerError, "rate limit failed")
		return
	} else if !allowed {
		c.Header("Retry-After", strconv.FormatInt(retryAfter, 10))
		JSONError(c, http.StatusTooManyRequests, "too many password reset attempts, please retry later")
		return
	}

	if err := h.verify.VerifyForPurpose(req.Email, req.Code, mail.PurposePasswordReset); err != nil {
		JSONServiceError(c, err, "failed to complete the password operation")
		return
	}

	userModel, err := h.users.GetByEmail(c.Request.Context(), req.Email)
	if err != nil {
		JSONError(c, http.StatusNotFound, "user not found")
		return
	}

	if err := h.users.ResetPassword(c.Request.Context(), userModel.ID, req.NewPassword); err != nil {
		switch {
		case errors.Is(err, user.ErrPasswordTooShort),
			errors.Is(err, user.ErrPasswordTooLong),
			errors.Is(err, user.ErrPasswordWeak),
			errors.Is(err, user.ErrSpecialCharacters):
			JSONServiceError(c, err, "failed to complete the password operation")
		default:
			h.logger.Error().Err(err).Msg("reset password failed")
			JSONError(c, http.StatusInternalServerError, "failed to reset password")
		}
		return
	}

	// 密码重置通常是账户恢复（用户怀疑凭据被盗）。不吊销会话时，攻击者
	// 手里的 refresh cookie 仍能无限续期，恢复动作对攻击者零影响。
	if h.refreshSessions != nil {
		revoked, revokeErr := h.refreshSessions.RevokeAllForUser(c.Request.Context(), userModel.ID, time.Now())
		if revokeErr != nil {
			// 不回滚：新密码已生效，旧会话最多再存活到下一次刷新。
			h.logger.Error().Err(revokeErr).Uint64("user_id", userModel.ID).Msg("revoke sessions after password reset failed")
		} else {
			h.logger.Info().Uint64("user_id", userModel.ID).Int("revoked", revoked).Msg("revoked refresh sessions after password reset")
		}
	}

	if err := h.verify.ConsumeVerifiedPurpose(req.Email, mail.PurposePasswordReset); err != nil {
		h.logger.Warn().Err(err).Msg("consume password reset code failed")
	}
	JSONSuccess(c, http.StatusOK, gin.H{"message": "password reset successfully"})
}
