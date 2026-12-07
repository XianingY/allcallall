package fcm

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"

	firebase "firebase.google.com/go/v4"
	"firebase.google.com/go/v4/messaging"
	"github.com/rs/zerolog"
	"google.golang.org/api/option"
)

// Manager handles Firebase Cloud Messaging operations
type Manager struct {
	logger   zerolog.Logger
	client   *messaging.Client
	enabled  bool
	disabled string
}

// required reports whether this deployment must have working push.
//
// The distinction matters because a missing credential used to be a Debug-level
// note: the process started, /ready passed, every dashboard stayed green, and
// the call notification "sent successfully" - while no phone ever rang. In a
// real deployment that is indistinguishable from a working service until a
// user reports a missed call.
//
// GIN_MODE is included because the chart sets it to release for every Pod, so
// it is the reliable signal that this is a real deployment even if APP_ENV was
// forgotten; APP_ENV alone is checked too because that is how the rest of the
// project decides (see runtime.AutoMigrateEnabledFromEnv).
func required() bool {
	if v := strings.ToLower(strings.TrimSpace(os.Getenv("FCM_DISABLED"))); v == "true" || v == "1" {
		return false
	}
	switch strings.ToLower(strings.TrimSpace(os.Getenv("APP_ENV"))) {
	case "production", "prod", "beta":
		return true
	}
	return strings.EqualFold(strings.TrimSpace(os.Getenv("GIN_MODE")), "release")
}

// NewManager creates a new FCM manager.
func NewManager(ctx context.Context, logger zerolog.Logger, serviceAccountPath string) (*Manager, error) {
	manager := &Manager{
		logger: logger.With().Str("component", "fcm_manager").Logger(),
	}

	if serviceAccountPath == "" {
		if required() {
			// Refuse to start. Incoming call notifications are the product: a
			// backend that cannot push is a backend that drops calls.
			return nil, errors.New(
				"FCM_SERVICE_ACCOUNT_PATH is required in this environment: without it " +
					"incoming call notifications are silently discarded while the service " +
					"reports itself healthy. Mount the service account and set the path, or " +
					"set APP_ENV/ GIN_MODE to a development value to run without push",
			)
		}
		manager.disabled = "FCM disabled: FCM_SERVICE_ACCOUNT_PATH is not configured"
		manager.logger.Warn().Msg(manager.disabled)
		return manager, nil
	}

	if _, err := os.Stat(serviceAccountPath); err != nil {
		return nil, fmt.Errorf("stat fcm service account: %w", err)
	}

	// option.WithCredentialsFile is deprecated in google.golang.org/api
	// v0.287.0: it accepts any credential JSON, so a file that is not a service
	// account can be loaded with more authority than intended. Pinning the
	// credential type keeps the failure mode narrow, and this env var is
	// documented as a service account path.
	app, err := firebase.NewApp(ctx, nil, option.WithAuthCredentialsFile(option.ServiceAccount, serviceAccountPath))
	if err != nil {
		return nil, fmt.Errorf("initialize firebase app: %w", err)
	}

	client, err := app.Messaging(ctx)
	if err != nil {
		return nil, fmt.Errorf("initialize firebase messaging: %w", err)
	}

	manager.client = client
	manager.enabled = true
	manager.logger.Info().Str("credentials_path", serviceAccountPath).Msg("fcm enabled")
	return manager, nil
}

// NewDisabledManagerForTests creates a manager that safely no-ops without external dependencies.
func NewDisabledManagerForTests(logger zerolog.Logger) *Manager {
	return &Manager{
		logger:   logger.With().Str("component", "fcm_manager").Logger(),
		disabled: "FCM disabled for test",
	}
}

// SendCallNotification sends an incoming call notification
func (m *Manager) SendCallNotification(ctx context.Context, fcmToken string, fromEmail string, displayName string, callID string) error {
	if fcmToken == "" {
		m.logger.Debug().Str("from", fromEmail).Msg("fcm token is empty, skipping notification")
		return nil
	}

	if !m.enabled || m.client == nil {
		m.logger.Debug().
			Str("from", fromEmail).
			Str("call_id", callID).
			Msg("fcm disabled, skipping call notification")
		return nil
	}

	message := &messaging.Message{
		Fid: fcmToken,
		Notification: &messaging.Notification{
			Title: "Incoming call",
			Body:  fmt.Sprintf("%s is calling you", displayName),
		},
		Data: map[string]string{
			"type":         "incoming_call",
			"call_id":      callID,
			"from_user":    displayName,
			"display_name": displayName,
			"from_email":   fromEmail,
		},
		Android: &messaging.AndroidConfig{
			Priority: "high",
			Data: map[string]string{
				"type":         "incoming_call",
				"call_id":      callID,
				"from_user":    displayName,
				"display_name": displayName,
				"from_email":   fromEmail,
			},
		},
		APNS: &messaging.APNSConfig{
			Headers: map[string]string{
				"apns-priority":  "10",
				"apns-push-type": "alert",
			},
			Payload: &messaging.APNSPayload{
				Aps: &messaging.Aps{
					Sound: "default",
				},
				CustomData: map[string]any{
					"type":         "incoming_call",
					"call_id":      callID,
					"from_user":    displayName,
					"display_name": displayName,
					"from_email":   fromEmail,
				},
			},
		},
	}

	messageID, err := m.client.Send(ctx, message)
	if err != nil {
		return fmt.Errorf("send call notification: %w", err)
	}

	m.logger.Info().
		Str("from", fromEmail).
		Str("call_id", callID).
		Str("message_id", messageID).
		Msg("call notification sent")
	return nil
}

// SendMissedCallNotification sends a missed call notification
func (m *Manager) SendMissedCallNotification(ctx context.Context, fcmToken string, fromEmail string, displayName string) error {
	if fcmToken == "" {
		m.logger.Debug().Str("from", fromEmail).Msg("fcm token is empty, skipping notification")
		return nil
	}

	if !m.enabled || m.client == nil {
		m.logger.Debug().
			Str("from", fromEmail).
			Msg("fcm disabled, skipping missed call notification")
		return nil
	}

	message := &messaging.Message{
		Fid: fcmToken,
		Notification: &messaging.Notification{
			Title: "Missed call",
			Body:  fmt.Sprintf("You missed a call from %s", displayName),
		},
		Data: map[string]string{
			"type":         "call_ended",
			"from_user":    displayName,
			"display_name": displayName,
			"from_email":   fromEmail,
		},
	}

	if _, err := m.client.Send(ctx, message); err != nil {
		return fmt.Errorf("send missed call notification: %w", err)
	}

	return nil
}

// Enabled reports whether FCM delivery is active.
func (m *Manager) Enabled() bool {
	return m != nil && m.enabled && m.client != nil
}

// DisabledReason returns the configured disabled reason, if any.
func (m *Manager) DisabledReason() error {
	if m == nil || m.disabled == "" {
		return nil
	}
	return errors.New(m.disabled)
}

// IsInvalidTokenError reports provider errors that mean a stored registration token is no longer usable.
func IsInvalidTokenError(err error) bool {
	return messaging.IsUnregistered(err) || messaging.IsInvalidArgument(err)
}
