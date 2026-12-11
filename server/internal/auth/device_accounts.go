package auth

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"time"

	"retroassembly/server/internal/db"
	"retroassembly/server/internal/failure"
)

// MaxDeviceAccounts is how many accounts one browser keeps signed in at once: the one in use and those set aside
const MaxDeviceAccounts = 5

// DeviceAccount is an account signed in on the browser asking, as its account menu lists it
type DeviceAccount struct {
	AvatarFileID *string `json:"avatarFileId"`
	// The one in use
	Current bool   `json:"current"`
	ID      string `json:"id"`
	// Switching to it asks for its password
	Locked   bool   `json:"locked"`
	Username string `json:"username"`
}

// KeptSession is a session a browser holds, with the account it signs in to. The token is the browser's own, and is
// never written anywhere but back into its cookies
type KeptSession struct {
	Account   DeviceAccount
	ExpiresAt time.Time
	Token     string
}

// switchLocked tells whether switching to an account asks for its password: as the account chose, or, with nothing
// chosen, only for an admin, who can delete games and manage the other accounts
func switchLocked(role string, chosen sql.NullInt64) bool {
	if chosen.Valid {
		return chosen.Int64 != 0
	}
	return Role(role) == RoleAdmin
}

// KeptSessions are the sessions among a browser's tokens that are still good, in the order given, one for each
// account: a token that's ended, expired or unknown is left out, as is a second one for the same account. Nothing is
// noted about the sessions, so one set aside doesn't look used. Whether a session is parked doesn't matter here: that
// is for what it's used as
func KeptSessions(ctx context.Context, database *sql.DB, tokens []string, authMode string) ([]KeptSession, error) {
	method := MethodPassword
	if authMode == "oidc" {
		method = MethodOIDC
	}
	now := db.Millis(time.Now())
	kept := []KeptSession{}
	seen := map[string]bool{}
	for _, token := range tokens {
		if token == "" {
			continue
		}
		var (
			session   = KeptSession{Token: token}
			expiresAt int64
			role      string
			lock      sql.NullInt64
		)
		err := database.QueryRowContext(ctx, `
			SELECT s.expires_at, u.avatar_file_id, u.id, u.role, u.switch_lock, u.username
			FROM sessions s INNER JOIN users u ON s.user_id = u.id
			WHERE s.token = ? AND s.status = ? AND u.status = ? AND s.authentication_method = ? AND s.expires_at > ?
			LIMIT 1`,
			hashToken(token), db.StatusNormal, db.StatusNormal, method, now,
		).Scan(&expiresAt, &session.Account.AvatarFileID, &session.Account.ID, &role, &lock, &session.Account.Username)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			return nil, err
		}
		if seen[session.Account.ID] {
			continue
		}
		seen[session.Account.ID] = true
		session.ExpiresAt = db.Time(expiresAt)
		session.Account.Locked = switchLocked(role, lock)
		kept = append(kept, session)
	}
	return kept, nil
}

// SwitchSession sets one session aside and takes another up, together: from signs in to nothing from then on, and to
// signs in again. Either may be empty, to only park or only take up
func SwitchSession(ctx context.Context, database *sql.DB, from, to string) error {
	transaction, err := database.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer transaction.Rollback()
	now := db.Millis(time.Now())
	for _, change := range []struct {
		token  string
		parked int
	}{{from, 1}, {to, 0}} {
		if change.token == "" {
			continue
		}
		if _, err := transaction.ExecContext(ctx, `UPDATE sessions SET parked = ?, updated_at = ? WHERE token = ?`,
			change.parked, now, hashToken(change.token)); err != nil {
			return err
		}
	}
	return transaction.Commit()
}

// CheckPassword checks an account's password, for something that asks for it again: an account without one, as with
// OIDC, has none that's right
func CheckPassword(ctx context.Context, database *sql.DB, userID, password string) error {
	var passwordHash sql.NullString
	err := database.QueryRowContext(ctx, `SELECT password_hash FROM users WHERE id = ? AND status = ? LIMIT 1`,
		userID, db.StatusNormal).Scan(&passwordHash)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	// Checked against a hash all the same, so the answer takes as long
	hash := unknownUserHash
	if err == nil && passwordHash.Valid && passwordHash.String != "" {
		hash = passwordHash.String
	}
	valid, err := VerifyPassword(ctx, hash, password)
	if err != nil {
		return err
	}
	if !valid || hash == unknownUserHash {
		return failure.New(http.StatusUnauthorized, "Invalid password")
	}
	return nil
}

// SetSwitchLock is the user's choice of whether switching to their account asks for its password
func SetSwitchLock(ctx context.Context, database *sql.DB, user *User, locked bool) error {
	value := 0
	if locked {
		value = 1
	}
	_, err := database.ExecContext(ctx, `UPDATE users SET switch_lock = ?, updated_at = ? WHERE id = ?`,
		value, db.Millis(time.Now()), user.ID)
	return err
}
