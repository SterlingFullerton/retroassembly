package auth

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"path"
	"strings"
	"time"

	"retroassembly/server/internal/db"
	"retroassembly/server/internal/failure"
)

// AvatarFolder is where an account's profile pictures are stored: avatars/<account id>
func AvatarFolder(userID string) string {
	return path.Join("avatars", userID)
}

// IsAvatarOf tells whether a file id is one of an account's own profile pictures, so it may be deleted when it's
// replaced or removed. One that climbs out of the folder with ".." isn't
func IsAvatarOf(fileID, userID string) bool {
	folder := AvatarFolder(userID) + "/"
	return userID != "" && strings.HasPrefix(fileID, folder) && path.Clean(fileID) == fileID &&
		!strings.Contains(strings.TrimPrefix(fileID, folder), "/")
}

// SetAvatar makes a file the account's profile picture, or takes its picture away when fileID is empty. It answers
// the picture it had, if any, for the caller to delete once it's no longer shown
func SetAvatar(ctx context.Context, database *sql.DB, userID, fileID string) (previous string, err error) {
	transaction, err := database.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer transaction.Rollback()
	var current sql.NullString
	err = transaction.QueryRowContext(ctx,
		`SELECT avatar_file_id FROM users WHERE id = ? AND status = ? LIMIT 1`, userID, db.StatusNormal).Scan(&current)
	if errors.Is(err, sql.ErrNoRows) {
		return "", failure.New(http.StatusNotFound, "User not found")
	}
	if err != nil {
		return "", err
	}
	var value any
	if fileID != "" {
		value = fileID
	}
	if _, err := transaction.ExecContext(ctx, `UPDATE users SET avatar_file_id = ?, updated_at = ? WHERE id = ?`,
		value, db.Millis(time.Now()), userID); err != nil {
		return "", err
	}
	return current.String, transaction.Commit()
}

// RemoveAccountAvatar takes another account's profile picture away. Only for admins
func RemoveAccountAvatar(ctx context.Context, database *sql.DB, admin *User, id string) (previous string, err error) {
	if _, err := assertIsAdmin(ctx, database, admin); err != nil {
		return "", err
	}
	return SetAvatar(ctx, database, id, "")
}
