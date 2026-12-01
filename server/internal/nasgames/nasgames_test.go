package nasgames

import (
	"encoding/json"
	"errors"
	"net/http"
	"testing"

	"nasgames/api"

	"retroassembly/server/internal/failure"
)

// What the service refuses reaches the player by its code, whatever words it's said in
func TestRefusalByCode(t *testing.T) {
	client := New("http://service", "key")
	for _, tc := range []struct {
		status int
		code   string
		want   string
	}{
		{http.StatusRequestEntityTooLarge, api.CodeSaveTooBig, api.CodeSaveTooBig},
		{http.StatusConflict, api.CodeAlreadyPlaying, api.CodeAlreadyPlaying},
		{http.StatusConflict, api.CodeLinked, api.CodeLinked},
		{http.StatusNotFound, api.CodeNoEmulator, api.CodeNoEmulator},
		{http.StatusGone, api.CodeEnding, CodePlaceGone},
		// One the app doesn't know is told by its status
		{http.StatusNotFound, "something_new", CodeNotFound},
		{http.StatusConflict, "something_new", api.CodeBusy},
		{http.StatusTeapot, "something_new", CodeBadRequest},
		// And the service's own trouble as the server's
		{http.StatusServiceUnavailable, api.CodeFull, CodeFull},
		{http.StatusInternalServerError, api.CodeFailed, CodeFailed},
	} {
		said, _ := json.Marshal(api.Failure{Code: tc.code, Message: "in any words"})
		var refused *failure.Error
		if err := client.refusal("POST /games", tc.status, said); !errors.As(err, &refused) || refused.Code != tc.want {
			t.Errorf("%d %s: %+v, want %s", tc.status, tc.code, err, tc.want)
		}
	}
}
