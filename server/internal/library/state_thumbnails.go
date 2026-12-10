package library

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"log"
	"strings"

	"retroassembly/server/internal/cdn"
	"retroassembly/server/internal/db"
	"retroassembly/server/internal/files"
)

// A save state's picture is a screenshot the browser sends as a PNG, as large as the game's canvas on the player's
// screen: up to 2704x2028 from a PSP game played full screen. It's kept as WebP, its longer side at most
// thumbnailLongest pixels, unless that isn't smaller or the picture can't be converted, when it's kept as it came.
// Saves made before are converted once (see ConvertStateThumbnails)

// thumbnailLongest is the longest side a save's picture is kept at: about three times the largest it's shown (some 250
// points wide), for phone screens, and more than any console's own picture (640x480 at most)
const thumbnailLongest = 960

// smallerThumbnail is a save state's picture as it's kept, and the extension of its file
func smallerThumbnail(picture []byte) ([]byte, string) {
	if webP, err := cdn.EncodeWebP(picture, thumbnailLongest); err == nil && len(webP) < len(picture) {
		return webP, ".webp"
	}
	return picture, ".png"
}

// ConvertStateThumbnails runs at startup: it converts the pictures of saves kept as PNG to WebP. Each save is pointed at
// its WebP once that's written, and only then is the PNG deleted, so a save never loses its picture. A picture that
// can't be converted is left as it is. It's how many were converted and the bytes saved
func ConvertStateThumbnails(ctx context.Context, database *sql.DB, storage files.Storage) (int, int64, error) {
	rows, err := database.QueryContext(ctx,
		`SELECT id, thumbnail_file_id FROM states WHERE status = ? AND thumbnail_file_id LIKE '%.png'`, db.StatusNormal)
	if err != nil {
		return 0, 0, err
	}
	type pending struct{ id, fileID string }
	var states []pending
	for rows.Next() {
		var each pending
		if err := rows.Scan(&each.id, &each.fileID); err != nil {
			rows.Close()
			return 0, 0, err
		}
		states = append(states, each)
	}
	if err := errors.Join(rows.Err(), rows.Close()); err != nil {
		return 0, 0, err
	}

	converted, saved := 0, int64(0)
	for _, state := range states {
		if ctx.Err() != nil {
			break
		}
		picture, err := storage.Read(state.fileID)
		if err != nil {
			continue
		}
		kept, extension := smallerThumbnail(picture)
		if extension != ".webp" {
			continue
		}
		webPFileID := strings.TrimSuffix(state.fileID, ".png") + extension
		if err := storage.Put(webPFileID, bytes.NewReader(kept)); err != nil {
			log.Println("Converting a save's picture failed", err)
			continue
		}
		// Only a save still pointing at its PNG is changed: one deleted meanwhile is left alone, with its WebP removed
		result, err := database.ExecContext(ctx,
			`UPDATE states SET thumbnail_file_id = ? WHERE id = ? AND thumbnail_file_id = ?`, webPFileID, state.id, state.fileID)
		changed := int64(0)
		if err == nil {
			changed, err = result.RowsAffected()
		}
		if err != nil || changed == 0 {
			storage.Delete(webPFileID)
			if err != nil {
				log.Println("Converting a save's picture failed", err)
			}
			continue
		}
		storage.Delete(state.fileID)
		converted++
		saved += int64(len(picture) - len(kept))
	}
	return converted, saved, nil
}
