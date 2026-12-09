package web

import (
	"bytes"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type withAvatar struct {
	AvatarFileID *string `json:"avatarFileId"`
	ID           string  `json:"id"`
	Username     string  `json:"username"`
}

// A tiny PNG's first bytes, enough for its kind to be told from its content
var pngPicture = []byte("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06\x00\x00\x00")

func avatarFile(content []byte, name string) map[string]uploadFile {
	return map[string]uploadFile{"file": {content: content, name: name}}
}

func storedAvatar(api *apiSetup, fileID string) string {
	return filepath.Join(os.Getenv("STORAGE_DIR"), filepath.FromSlash(fileID))
}

func TestOwnAvatar(t *testing.T) {
	api := newAPI(t)
	admin := api.register(t, "admin")
	player := api.register(t, "player")

	// None at first
	var me withAvatar
	player.expectJSON(http.StatusOK, &me, player.get("/api/v1/users/current"))
	if me.AvatarFileID != nil {
		t.Fatalf("avatar before any: %v", *me.AvatarFileID)
	}

	// Added: stored by what it is, whatever it's called, and shown to the account and to others
	player.expectJSON(http.StatusOK, &me, player.multipart(http.MethodPost, "/api/v1/users/current/avatar", nil,
		avatarFile(pngPicture, "me.webp")))
	if me.AvatarFileID == nil || !strings.HasPrefix(*me.AvatarFileID, "avatars/"+player.id+"/") ||
		!strings.HasSuffix(*me.AvatarFileID, ".png") {
		t.Fatalf("avatar: %+v", me)
	}
	first := *me.AvatarFileID
	player.expectJSON(http.StatusOK, &me, player.get("/api/v1/users/current"))
	if me.AvatarFileID == nil || *me.AvatarFileID != first {
		t.Fatalf("current user's avatar: %+v", me)
	}
	for _, reader := range []*apiUser{player, admin} {
		if body := reader.expect(http.StatusOK, reader.get("/api/v1/files/"+first)); !bytes.Equal(body, pngPicture) {
			t.Fatalf("%s read %q", reader.id, body)
		}
	}
	var accounts []withAvatar
	admin.expectJSON(http.StatusOK, &accounts, admin.get("/api/v1/users"))
	if accounts[1].AvatarFileID == nil || *accounts[1].AvatarFileID != first {
		t.Fatalf("accounts: %+v", accounts)
	}

	// Replaced: the old file goes
	player.expectJSON(http.StatusOK, &me, player.multipart(http.MethodPost, "/api/v1/users/current/avatar", nil,
		avatarFile(pngPicture, "again.png")))
	if me.AvatarFileID == nil || *me.AvatarFileID == first {
		t.Fatalf("replaced: %+v", me)
	}
	if _, err := os.Stat(storedAvatar(api, first)); !os.IsNotExist(err) {
		t.Fatalf("the replaced picture is still there: %v", err)
	}

	// Removed: none, and its file goes too
	second := *me.AvatarFileID
	player.expectJSON(http.StatusOK, &me, player.send(http.MethodDelete, "/api/v1/users/current/avatar", "", nil))
	if me.AvatarFileID != nil {
		t.Fatalf("removed: %+v", me)
	}
	if _, err := os.Stat(storedAvatar(api, second)); !os.IsNotExist(err) {
		t.Fatalf("the removed picture is still there: %v", err)
	}
	if api.count(t, `SELECT count(*) FROM users WHERE avatar_file_id IS NOT NULL`) != 0 {
		t.Fatal("an avatar is still set")
	}
}

func TestAvatarIsAPicture(t *testing.T) {
	api := newAPI(t)
	player := api.register(t, "player")
	// Not a picture, whatever its name says
	player.expect(http.StatusBadRequest, player.multipart(http.MethodPost, "/api/v1/users/current/avatar", nil,
		avatarFile([]byte("<svg onload=alert(1)>"), "me.png")))
	// Too big
	player.expect(http.StatusRequestEntityTooLarge, player.multipart(http.MethodPost, "/api/v1/users/current/avatar",
		nil, avatarFile(append(append([]byte{}, pngPicture...), make([]byte, 3<<20)...), "big.png")))
	// No file
	player.expect(http.StatusBadRequest, player.multipart(http.MethodPost, "/api/v1/users/current/avatar", nil, nil))
	if api.count(t, `SELECT count(*) FROM users WHERE avatar_file_id IS NOT NULL`) != 0 {
		t.Fatal("an avatar was set")
	}
	// Someone not signed in can't set one or see one
	stranger := api.browser(t)
	stranger.expect(http.StatusUnauthorized, stranger.multipart(http.MethodPost, "/api/v1/users/current/avatar", nil,
		avatarFile(pngPicture, "me.png")))
}

func TestAdminRemovesAnAvatar(t *testing.T) {
	api := newAPI(t)
	admin := api.register(t, "admin")
	player := api.register(t, "player")
	other := api.register(t, "other")
	var me withAvatar
	player.expectJSON(http.StatusOK, &me, player.multipart(http.MethodPost, "/api/v1/users/current/avatar", nil,
		avatarFile(pngPicture, "me.png")))
	fileID := *me.AvatarFileID

	// Only an admin may take away someone else's
	other.expect(http.StatusForbidden, other.send(http.MethodDelete, "/api/v1/users/"+player.id+"/avatar", "", nil))
	admin.expect(http.StatusNotFound, admin.send(http.MethodDelete, "/api/v1/users/missing/avatar", "", nil))
	admin.expect(http.StatusOK, admin.send(http.MethodDelete, "/api/v1/users/"+player.id+"/avatar", "", nil))
	player.expectJSON(http.StatusOK, &me, player.get("/api/v1/users/current"))
	if me.AvatarFileID != nil {
		t.Fatalf("after the admin removed it: %+v", me)
	}
	if _, err := os.Stat(storedAvatar(api, fileID)); !os.IsNotExist(err) {
		t.Fatalf("the picture is still there: %v", err)
	}
}

func TestAvatarGoesWithTheAccount(t *testing.T) {
	api := newAPI(t)
	admin := api.register(t, "admin")
	player := api.register(t, "player")
	var me withAvatar
	player.expectJSON(http.StatusOK, &me, player.multipart(http.MethodPost, "/api/v1/users/current/avatar", nil,
		avatarFile(pngPicture, "me.png")))
	admin.expect(http.StatusOK, admin.send(http.MethodDelete, "/api/v1/users/"+player.id, "", nil))
	if _, err := os.Stat(storedAvatar(api, *me.AvatarFileID)); !os.IsNotExist(err) {
		t.Fatalf("the deleted account's picture is still there: %v", err)
	}
	if api.count(t, `SELECT count(*) FROM users WHERE avatar_file_id IS NOT NULL`) != 0 {
		t.Fatal("the deleted account still names its picture")
	}
}

func TestSharedGameShowsTheHostsAvatar(t *testing.T) {
	api := newAPI(t)
	host := api.register(t, "host")
	guest := api.register(t, "guest")
	var me withAvatar
	host.expectJSON(http.StatusOK, &me, host.multipart(http.MethodPost, "/api/v1/users/current/avatar", nil,
		avatarFile(pngPicture, "me.png")))
	host.expect(http.StatusOK, host.json(http.MethodPost, "/api/v1/play_together/invitations",
		map[string]string{"controls": "nes", "offer": "offer", "title": "Quest"}))
	var listed []struct {
		Host       string `json:"host"`
		HostAvatar string `json:"hostAvatar"`
	}
	guest.expectJSON(http.StatusOK, &listed, guest.get("/api/v1/play_together/invitations"))
	if len(listed) != 1 || listed[0].Host != "host" || listed[0].HostAvatar != *me.AvatarFileID {
		t.Fatalf("listed: %+v", listed)
	}
}
