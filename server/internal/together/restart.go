package together

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"net/http"
	"time"

	"retroassembly/server/internal/failure"
)

// A host and a guest whose connection is lost can make it again, through the server: the host leaves a new offer,
// which the guest collects and answers, and the host collects that answer. Their browsers then find each other again,
// over whatever networks they're on now. Each pair has a mailbox for it from the moment the guest answers, found by
// a token only the two of them are given, which only they may use

const (
	// How long a pair's mailbox lasts after either of them last used it. A pair that never loses its connection never
	// uses it, so it lasts as long as any game played together
	restartLifetime = 12 * time.Hour
	// Far more than play at once: a limit on what signed-in users can make the server remember
	maxRestarts = 1000
	tokenLength = 16
)

// The codes the browser tells a mailbox's failures apart by: the mailbox is gone, closed by one of the two, or a newer
// offer has replaced the one answered
const (
	CodeNoRestart = "together_no_restart"
	CodeOldOffer  = "together_old_offer"
)

var (
	ErrNoRestart = failure.Coded(http.StatusNotFound, CodeNoRestart, "No such game to reconnect to")
	ErrOldOffer  = failure.Coded(http.StatusConflict, CodeOldOffer, "The host has sent a newer offer")
	errTimeUp    = errors.New("time up")
)

type restart struct {
	hostID, guestID string
	// The host's latest offer, numbered from 1, and the guest's answer to it, if any
	offer  string
	round  int
	answer string
	// Closed and made again whenever the offer or the answer changes, to wake whoever waits for either
	changed  chan struct{}
	lastUsed time.Time
}

func (r *restart) change() {
	close(r.changed)
	r.changed = make(chan struct{})
}

func newToken() string {
	bytes := make([]byte, tokenLength)
	if _, err := rand.Read(bytes); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(bytes)
}

// openRestart makes a pair's mailbox and returns its token, or "" when the server has too many: the pair plays on
// without one, and a connection they lose isn't made again. Called with the lock held
func (i *Invitations) openRestart(hostID, guestID string) string {
	now := i.now()
	for token, each := range i.restarts {
		if now.After(each.lastUsed.Add(restartLifetime)) {
			delete(i.restarts, token)
		}
	}
	if len(i.restarts) >= maxRestarts {
		return ""
	}
	token := newToken()
	i.restarts[token] = &restart{hostID: hostID, guestID: guestID, changed: make(chan struct{}), lastUsed: now}
	return token
}

// mailbox is the pair's mailbox under a token, for one of them. Called with the lock held
func (i *Invitations) mailbox(token, userID string, host bool) (*restart, error) {
	found := i.restarts[token]
	if found == nil || i.now().After(found.lastUsed.Add(restartLifetime)) {
		return nil, ErrNoRestart
	}
	if (host && found.hostID != userID) || (!host && found.guestID != userID) {
		return nil, ErrNoRestart
	}
	found.lastUsed = i.now()
	return found, nil
}

// OfferRestart leaves the host's new offer for their guest, in place of any before it, and returns its number
func (i *Invitations) OfferRestart(token, hostID, offer string) (int, error) {
	if len(offer) > maxTextLength {
		return 0, ErrTooLong
	}
	i.mu.Lock()
	defer i.mu.Unlock()
	found, err := i.mailbox(token, hostID, true)
	if err != nil {
		return 0, err
	}
	found.round++
	found.offer, found.answer = offer, ""
	found.change()
	return found.round, nil
}

// waitFor waits up to the given time for what `ready` finds in the pair's mailbox, looking again each time it changes.
// errTimeUp when the time is up first
func (i *Invitations) waitFor(ctx context.Context, token, userID string, host bool, wait time.Duration,
	ready func(*restart) (bool, error)) error {
	timer := time.NewTimer(wait)
	defer timer.Stop()
	for {
		i.mu.Lock()
		found, err := i.mailbox(token, userID, host)
		done := false
		if err == nil {
			done, err = ready(found)
		}
		if done || err != nil {
			i.mu.Unlock()
			return err
		}
		changed := found.changed
		i.mu.Unlock()
		select {
		case <-changed:
		case <-timer.C:
			return errTimeUp
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}

// WaitForRestartOffer gives the guest the host's offer that came after the one numbered `after`, and its number,
// waiting up to the given time for one. With none by then it returns "", for the guest to ask again
func (i *Invitations) WaitForRestartOffer(ctx context.Context, token, guestID string, after int, wait time.Duration) (string, int, error) {
	var offer string
	var number int
	err := i.waitFor(ctx, token, guestID, false, wait, func(found *restart) (bool, error) {
		if found.round > after {
			offer, number = found.offer, found.round
			return true, nil
		}
		return false, nil
	})
	if errors.Is(err, errTimeUp) {
		return "", 0, nil
	}
	return offer, number, err
}

// AnswerRestart leaves the guest's answer to the host's offer numbered `round`. An answer to an offer the host has
// since replaced is turned away: the host no longer waits for it
func (i *Invitations) AnswerRestart(token, guestID string, round int, answer string) error {
	if len(answer) > maxTextLength {
		return ErrTooLong
	}
	i.mu.Lock()
	defer i.mu.Unlock()
	found, err := i.mailbox(token, guestID, false)
	if err != nil {
		return err
	}
	if round != found.round {
		return ErrOldOffer
	}
	found.answer = answer
	found.change()
	return nil
}

// WaitForRestartAnswer gives the host the guest's answer to their offer numbered `round`, waiting up to the given time
// for one. With none by then it returns "", for the host to ask again
func (i *Invitations) WaitForRestartAnswer(ctx context.Context, token, hostID string, round int, wait time.Duration) (string, error) {
	var answer string
	err := i.waitFor(ctx, token, hostID, true, wait, func(found *restart) (bool, error) {
		if found.round != round {
			return false, ErrOldOffer
		}
		answer = found.answer
		return answer != "", nil
	})
	if errors.Is(err, errTimeUp) {
		return "", nil
	}
	return answer, err
}

// HasRestart is whether a pair's mailbox is still there for one of them: the other closes it as they leave, or join
// again afresh
func (i *Invitations) HasRestart(token, userID string) bool {
	i.mu.Lock()
	defer i.mu.Unlock()
	found := i.restarts[token]
	return found != nil && (found.hostID == userID || found.guestID == userID)
}

// CloseRestart forgets a pair's mailbox, for either of them, once they've stopped playing together
func (i *Invitations) CloseRestart(token, userID string) {
	i.mu.Lock()
	defer i.mu.Unlock()
	found := i.restarts[token]
	if found != nil && (found.hostID == userID || found.guestID == userID) {
		delete(i.restarts, token)
	}
}
