package auth

import "testing"

func TestIsAvatarOf(t *testing.T) {
	for fileID, want := range map[string]bool{
		"avatars/u1/a.webp":          true,
		"avatars/u2/a.webp":          false,
		"avatars/u1/../u2/a.webp":    false,
		"avatars/u1/sub/a.webp":      false,
		"attachments/u1/nes/x/a.png": false,
		"avatars/u1/":                false,
		"":                           false,
	} {
		if got := IsAvatarOf(fileID, "u1"); got != want {
			t.Errorf("%q: %v", fileID, got)
		}
	}
	if IsAvatarOf("avatars//a.webp", "") {
		t.Error("an empty account id")
	}
}
