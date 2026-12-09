package web

import (
	"io"
	"net/http"
	"path"

	"retroassembly/server/internal/auth"
	"retroassembly/server/internal/failure"
	"retroassembly/server/internal/ids"
	"retroassembly/server/internal/library"
)

// avatarBodyLimit bounds a profile picture's upload. The app sends a small square WebP; this leaves room for a
// browser that can't make WebP and sends PNG
const avatarBodyLimit = 2 << 20

// The kinds of picture a profile picture may be, by what its content is rather than its name, each stored with its
// own extension
var avatarTypes = map[string]string{"image/gif": ".gif", "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp"}

var errNotAnImage = failure.New(http.StatusBadRequest, "File must be a PNG, JPEG, GIF or WebP picture")

// POST /api/v1/users/current/avatar: the signed-in user's profile picture, in place of any they had. Answers the
// account as /api/v1/users/current does
func (s *Server) setOwnAvatar(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	if !parseForm(w, r, avatarBodyLimit) {
		return
	}
	var check validation
	upload := formFile(r, "file")
	check.File("file", upload, r.PostForm, "File")
	if check.Failed(w) {
		return
	}
	file, err := upload.Open()
	if err != nil {
		writeError(w, err)
		return
	}
	defer file.Close()
	head := make([]byte, 512)
	n, err := io.ReadFull(file, head)
	if err != nil && err != io.ErrUnexpectedEOF && err != io.EOF {
		writeError(w, err)
		return
	}
	extension, ok := avatarTypes[http.DetectContentType(head[:n])]
	if !ok {
		writeError(w, errNotAnImage)
		return
	}
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		writeError(w, err)
		return
	}
	user := scope.User
	fileID := path.Join(auth.AvatarFolder(user.ID), ids.New()+extension)
	if err := scope.Storage.Put(fileID, file); err != nil {
		writeError(w, err)
		return
	}
	previous, err := auth.SetAvatar(r.Context(), s.database, user.ID, fileID)
	if err != nil {
		scope.Storage.Delete(fileID)
		writeError(w, err)
		return
	}
	removeAvatar(scope, user.ID, previous)
	updated := *user
	updated.AvatarFileID = &fileID
	writeJSON(w, http.StatusOK, updated)
}

// DELETE /api/v1/users/current/avatar: the signed-in user's profile picture, taken away. Answers the account
func (s *Server) removeOwnAvatar(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	user := scope.User
	previous, err := auth.SetAvatar(r.Context(), s.database, user.ID, "")
	if err != nil {
		writeError(w, err)
		return
	}
	removeAvatar(scope, user.ID, previous)
	updated := *user
	updated.AvatarFileID = nil
	writeJSON(w, http.StatusOK, updated)
}

// DELETE /api/v1/users/{id}/avatar: an account's profile picture, which an admin takes away
func (s *Server) removeAccountAvatar(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	id := r.PathValue("id")
	previous, err := auth.RemoveAccountAvatar(r.Context(), s.database, scope.User, id)
	if err != nil {
		writeError(w, err)
		return
	}
	removeAvatar(scope, id, previous)
	writeJSON(w, http.StatusOK, map[string]bool{"success": true})
}

// removeAvatar deletes a profile picture no longer shown, when it's one stored as that account's: a file id set any
// other way is left alone
func removeAvatar(scope library.Scope, userID, fileID string) {
	if auth.IsAvatarOf(fileID, userID) {
		scope.Storage.Delete(fileID)
	}
}

// avatarOf is an account's profile picture's file id, or nothing
func avatarOf(user *auth.User) string {
	if user == nil || user.AvatarFileID == nil {
		return ""
	}
	return *user.AvatarFileID
}
