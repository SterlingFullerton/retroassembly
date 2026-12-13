package together

import (
	"context"
	"errors"
	"testing"
	"time"
)

// A pair who joined through an invitation, and the token of their mailbox
func joinedPair(t *testing.T, invitations *Invitations) string {
	t.Helper()
	code, err := invitations.Open("host", game)
	if err != nil {
		t.Fatal(err)
	}
	token, err := invitations.Answer(code, guest, "the answer")
	if err != nil || token == "" {
		t.Fatalf("token %q, %v", token, err)
	}
	answered, err := invitations.WaitForAnswer(context.Background(), code, "host", time.Second)
	if err != nil || answered.Restart != token {
		t.Fatalf("host's token %q, guest's %q, %v", answered.Restart, token, err)
	}
	return token
}

func TestAPairMakesTheirConnectionAgain(t *testing.T) {
	invitations := New()
	token := joinedPair(t, invitations)
	ctx := context.Background()

	// Nothing yet: the guest is told to ask again
	offer, _, err := invitations.WaitForRestartOffer(ctx, token, guest.ID, 0, 10*time.Millisecond)
	if err != nil || offer != "" {
		t.Fatalf("no offer yet: %q, %v", offer, err)
	}

	// An offer left while the guest waits is given at once
	go func() {
		time.Sleep(20 * time.Millisecond)
		invitations.OfferRestart(token, "host", "offer 1")
	}()
	started := time.Now()
	offer, number, err := invitations.WaitForRestartOffer(ctx, token, guest.ID, 0, 5*time.Second)
	if err != nil || offer != "offer 1" || number != 1 || time.Since(started) > time.Second {
		t.Fatalf("offer %q #%d, %v after %s", offer, number, err, time.Since(started))
	}
	// Asked for one after it, the guest waits for the next
	offer, _, _ = invitations.WaitForRestartOffer(ctx, token, guest.ID, 1, 10*time.Millisecond)
	if offer != "" {
		t.Fatalf("same offer again: %q", offer)
	}

	// The answer, left while the host waits, is given at once
	go func() {
		time.Sleep(20 * time.Millisecond)
		invitations.AnswerRestart(token, guest.ID, 1, "answer 1")
	}()
	answer, err := invitations.WaitForRestartAnswer(ctx, token, "host", 1, 5*time.Second)
	if err != nil || answer != "answer 1" {
		t.Fatalf("answer %q, %v", answer, err)
	}

	// A newer offer replaces the last: an answer to the old one is turned away, and the host waiting for one is told
	if number, _ := invitations.OfferRestart(token, "host", "offer 2"); number != 2 {
		t.Fatalf("second offer #%d", number)
	}
	if err := invitations.AnswerRestart(token, guest.ID, 1, "late"); !errors.Is(err, ErrOldOffer) {
		t.Fatalf("answer to an old offer: %v", err)
	}
	if _, err := invitations.WaitForRestartAnswer(ctx, token, "host", 1, time.Second); !errors.Is(err, ErrOldOffer) {
		t.Fatalf("waiting for an old offer's answer: %v", err)
	}
	answer, _ = invitations.WaitForRestartAnswer(ctx, token, "host", 2, 10*time.Millisecond)
	if answer != "" {
		t.Fatalf("an answer before the guest gave one: %q", answer)
	}

	// Someone who lets go of their request is let go
	cancelled, cancel := context.WithCancel(ctx)
	cancel()
	if _, _, err := invitations.WaitForRestartOffer(cancelled, token, guest.ID, 2, time.Hour); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled wait: %v", err)
	}
}

func TestOnlyThePairUseTheirMailbox(t *testing.T) {
	invitations := New()
	token := joinedPair(t, invitations)
	ctx := context.Background()

	if _, err := invitations.OfferRestart(token, guest.ID, "an offer"); !errors.Is(err, ErrNoRestart) {
		t.Fatalf("offer by the guest: %v", err)
	}
	if _, err := invitations.OfferRestart(token, other.ID, "an offer"); !errors.Is(err, ErrNoRestart) {
		t.Fatalf("offer by someone else: %v", err)
	}
	if _, err := invitations.OfferRestart("no such token", "host", "an offer"); !errors.Is(err, ErrNoRestart) {
		t.Fatalf("offer under another token: %v", err)
	}
	invitations.OfferRestart(token, "host", "the offer")
	if _, _, err := invitations.WaitForRestartOffer(ctx, token, other.ID, 0, time.Millisecond); !errors.Is(err, ErrNoRestart) {
		t.Fatalf("offer collected by someone else: %v", err)
	}
	if err := invitations.AnswerRestart(token, other.ID, 1, "an answer"); !errors.Is(err, ErrNoRestart) {
		t.Fatalf("answer by someone else: %v", err)
	}
	if _, err := invitations.WaitForRestartAnswer(ctx, token, guest.ID, 1, time.Millisecond); !errors.Is(err, ErrNoRestart) {
		t.Fatalf("answer collected by the guest: %v", err)
	}
	long := string(make([]byte, maxTextLength+1))
	if _, err := invitations.OfferRestart(token, "host", long); !errors.Is(err, ErrTooLong) {
		t.Fatalf("long offer: %v", err)
	}
	if err := invitations.AnswerRestart(token, guest.ID, 1, long); !errors.Is(err, ErrTooLong) {
		t.Fatalf("long answer: %v", err)
	}

	// Someone else can't close it; either of the pair can
	invitations.CloseRestart(token, other.ID)
	if _, err := invitations.OfferRestart(token, "host", "an offer"); err != nil {
		t.Fatalf("after someone else closed it: %v", err)
	}
	if !invitations.HasRestart(token, "host") || !invitations.HasRestart(token, guest.ID) || invitations.HasRestart(token, other.ID) {
		t.Fatal("told the wrong people it's there")
	}
	invitations.CloseRestart(token, guest.ID)
	if _, err := invitations.OfferRestart(token, "host", "an offer"); !errors.Is(err, ErrNoRestart) {
		t.Fatalf("after the guest closed it: %v", err)
	}
	if invitations.HasRestart(token, "host") {
		t.Fatal("still there for the host after the guest closed it")
	}
}

// A mailbox lasts while it's used, and is forgotten some time after it last was. There's a limit to how many there are:
// past it, a pair plays on without one
func TestMailboxesAreForgottenAndLimited(t *testing.T) {
	invitations := New()
	now := time.Now()
	invitations.now = func() time.Time { return now }
	token := joinedPair(t, invitations)

	now = now.Add(restartLifetime - time.Minute)
	if _, err := invitations.OfferRestart(token, "host", "an offer"); err != nil {
		t.Fatalf("used in time: %v", err)
	}
	now = now.Add(restartLifetime - time.Minute)
	if _, _, err := invitations.WaitForRestartOffer(context.Background(), token, guest.ID, 0, time.Millisecond); err != nil {
		t.Fatalf("used again in time: %v", err)
	}
	now = now.Add(restartLifetime + time.Second)
	if _, err := invitations.OfferRestart(token, "host", "an offer"); !errors.Is(err, ErrNoRestart) {
		t.Fatalf("after its time: %v", err)
	}

	for range maxRestarts {
		invitations.openRestart("host", guest.ID)
	}
	code, _ := invitations.Open("host", game)
	token, err := invitations.Answer(code, guest, "the answer")
	if err != nil || token != "" {
		t.Fatalf("past the limit: token %q, %v", token, err)
	}
	// Forgotten ones make room
	now = now.Add(restartLifetime + time.Second)
	if invitations.openRestart("host", guest.ID) == "" {
		t.Fatal("no room once the others were forgotten")
	}
}
