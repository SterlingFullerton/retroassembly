package together

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

var (
	game  = Invitation{Controls: "nes", Offer: "the offer", Title: "Balloon Fight"}
	guest = Guest{ID: "guest", Name: "Guest"}
	other = Guest{ID: "other", Name: "Other"}
)

func TestAGuestFindsAndAnswersAnInvitation(t *testing.T) {
	invitations := New()
	code, err := invitations.Open("host", game)
	if err != nil {
		t.Fatal(err)
	}
	if len(code) != codeLength || strings.Trim(code, alphabet) != "" {
		t.Fatalf("code %q", code)
	}

	// However the guest types it
	typed := strings.ToLower(code[:3]) + " " + code[3:]
	found, err := invitations.Find(typed, guest)
	if err != nil || found != game {
		t.Fatalf("found %+v, %v", found, err)
	}
	if _, err := invitations.Find("NOSUCH", guest); !errors.Is(err, ErrNotFound) {
		t.Fatalf("unknown code: %v", err)
	}
	// The guest who found it has it to themselves: no one else is given the host's offer, or may answer
	if _, err := invitations.Find(code, other); !errors.Is(err, ErrJoining) {
		t.Fatalf("found by someone else: %v", err)
	}
	if _, err := invitations.Answer(code, other, "another answer"); !errors.Is(err, ErrJoining) {
		t.Fatalf("answered by someone else: %v", err)
	}
	if _, err := invitations.Find(code, guest); err != nil {
		t.Fatalf("found again by the guest: %v", err)
	}

	if _, err := invitations.Answer(typed, guest, "the answer"); err != nil {
		t.Fatal(err)
	}
	// Only one guest joins, and once one has, no one is given the offer
	if _, err := invitations.Answer(code, guest, "another answer"); !errors.Is(err, ErrAnswered) {
		t.Fatalf("second answer: %v", err)
	}
	if _, err := invitations.Find(code, guest); !errors.Is(err, ErrAnswered) {
		t.Fatalf("found once answered: %v", err)
	}

	// Someone else can't collect the host's answer
	if _, err := invitations.WaitForAnswer(context.Background(), code, "other", time.Second); !errors.Is(err, ErrNotFound) {
		t.Fatalf("other user's wait: %v", err)
	}
	answered, err := invitations.WaitForAnswer(context.Background(), code, "host", time.Second)
	if err != nil || answered.Answer != "the answer" || answered.Guest != guest || answered.Restart == "" {
		t.Fatalf("answered %+v, %v", answered, err)
	}
	// Collected, it's gone
	if _, err := invitations.Find(code, guest); !errors.Is(err, ErrNotFound) {
		t.Fatalf("after collecting: %v", err)
	}
}

func TestAHostWaitsForAnAnswer(t *testing.T) {
	invitations := New()
	code, _ := invitations.Open("host", game)

	// None yet: the host is told to ask again
	answered, err := invitations.WaitForAnswer(context.Background(), code, "host", 10*time.Millisecond)
	if err != nil || answered.Answer != "" {
		t.Fatalf("no answer yet: %+v, %v", answered, err)
	}

	// One that arrives while the host waits is given at once
	go func() {
		time.Sleep(20 * time.Millisecond)
		invitations.Answer(code, guest, "the answer")
	}()
	started := time.Now()
	answered, err = invitations.WaitForAnswer(context.Background(), code, "host", 5*time.Second)
	if err != nil || answered.Answer != "the answer" || time.Since(started) > time.Second {
		t.Fatalf("answered %+v, %v after %s", answered, err, time.Since(started))
	}

	// A host who stops waiting is let go
	code, _ = invitations.Open("host", game)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := invitations.WaitForAnswer(ctx, code, "host", 5*time.Second); !errors.Is(err, context.Canceled) {
		t.Fatalf("cancelled wait: %v", err)
	}
}

func TestInvitationsAreWithdrawnAndForgotten(t *testing.T) {
	invitations := New()
	now := time.Now()
	invitations.now = func() time.Time { return now }

	first, _ := invitations.Open("host", game)
	// A host shares one game at a time
	second, _ := invitations.Open("host", game)
	if _, err := invitations.Find(first, guest); !errors.Is(err, ErrNotFound) {
		t.Fatalf("earlier invitation: %v", err)
	}
	if _, err := invitations.Find(second, guest); err != nil {
		t.Fatal(err)
	}

	// Only its host withdraws it
	invitations.Close(second, "other")
	if _, err := invitations.Find(second, guest); err != nil {
		t.Fatal(err)
	}
	invitations.Close(second, "host")
	if _, err := invitations.Find(second, guest); !errors.Is(err, ErrNotFound) {
		t.Fatalf("withdrawn: %v", err)
	}

	// One no guest comes for is forgotten
	third, _ := invitations.Open("host", game)
	now = now.Add(lifetime + time.Second)
	if _, err := invitations.Find(third, guest); !errors.Is(err, ErrNotFound) {
		t.Fatalf("after its time: %v", err)
	}
	if _, err := invitations.Answer(third, guest, "late"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("late answer: %v", err)
	}
}

// An invitation lasts while its host asks for the answer, however long the guest takes to come, and ends soon after
// the host stops asking. A guest who found it and never answered lets it go after a while
func TestInvitationsLastWhileTheirHostWaits(t *testing.T) {
	invitations := New()
	now := time.Now()
	invitations.now = func() time.Time { return now }
	code, _ := invitations.Open("host", game)
	for range 30 {
		if _, err := invitations.WaitForAnswer(context.Background(), code, "host", time.Millisecond); err != nil {
			t.Fatalf("waiting: %v", err)
		}
		now = now.Add(lifetime - time.Second)
	}
	if _, err := invitations.Find(code, other); err != nil {
		t.Fatalf("found after the host waited half an hour: %v", err)
	}
	// The guest who found it went away; someone else may join once their time to answer is over
	invitations.WaitForAnswer(context.Background(), code, "host", time.Millisecond)
	now = now.Add(reservation / 2)
	if _, err := invitations.Find(code, guest); !errors.Is(err, ErrJoining) {
		t.Fatalf("found while someone else is joining: %v", err)
	}
	invitations.WaitForAnswer(context.Background(), code, "host", time.Millisecond)
	now = now.Add(reservation / 2)
	if _, err := invitations.Answer(code, guest, "the answer"); err != nil {
		t.Fatalf("answered after the first guest's time: %v", err)
	}

	// The host stopped asking
	code, _ = invitations.Open("host", game)
	invitations.WaitForAnswer(context.Background(), code, "host", time.Millisecond)
	now = now.Add(lifetime + time.Second)
	if _, err := invitations.Find(code, guest); !errors.Is(err, ErrNotFound) {
		t.Fatalf("found after the host went away: %v", err)
	}
}

func TestInvitationsAreLimited(t *testing.T) {
	invitations := New()
	long := strings.Repeat("x", maxTextLength+1)
	if _, err := invitations.Open("host", Invitation{Offer: long}); !errors.Is(err, ErrTooLong) {
		t.Fatalf("long offer: %v", err)
	}
	code, _ := invitations.Open("host", game)
	if _, err := invitations.Answer(code, guest, long); !errors.Is(err, ErrTooLong) {
		t.Fatalf("long answer: %v", err)
	}
	for i := 1; i < maxInvitations; i++ {
		if _, err := invitations.Open("host"+string(rune('a'+i%26))+string(rune('a'+i/26)), game); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := invitations.Open("one too many", game); !errors.Is(err, ErrTooMany) {
		t.Fatalf("too many: %v", err)
	}
}

func TestGamesShownToEveryone(t *testing.T) {
	invitations := New()
	now := time.Now()
	invitations.now = func() time.Time { return now }
	if list := invitations.List(); len(list) != 0 {
		t.Fatalf("nothing shared: %+v", list)
	}

	shown := Invitation{Controls: "nes", Host: "ann", Offer: "an offer", Title: "Balloon Fight"}
	first, _ := invitations.Open("ann", shown)
	now = now.Add(time.Second)
	later := shown
	later.Host, later.Title = "cat", "Bubble Bobble"
	second, _ := invitations.Open("cat", later)

	list := invitations.List()
	if len(list) != 2 || list[0] != (Listing{Code: first, Controls: "nes", Host: "ann", Title: "Balloon Fight"}) ||
		list[1].Code != second || list[1].Title != "Bubble Bobble" {
		t.Fatalf("list %+v", list)
	}

	// A game someone has joined is no longer offered
	invitations.Answer(first, guest, "an answer")
	if list := invitations.List(); len(list) != 1 || list[0].Code != second {
		t.Fatalf("after joining: %+v", list)
	}
	// Nor one no one came for
	now = now.Add(lifetime + time.Second)
	if list := invitations.List(); len(list) != 0 {
		t.Fatalf("after their time: %+v", list)
	}
}

// A game whose host has gone, their page closed without withdrawing it, is no longer offered: no one would answer
func TestGamesOfHostsWhoLeftAreNotShown(t *testing.T) {
	invitations := New()
	now := time.Now()
	invitations.now = func() time.Time { return now }
	code, _ := invitations.Open("host", game)

	// While the host's request for the answer waits, however long, the game is offered
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		invitations.WaitForAnswer(ctx, code, "host", time.Hour)
		close(done)
	}()
	for asking := 0; asking == 0; {
		invitations.mu.Lock()
		asking = invitations.waiting[code].asking
		invitations.mu.Unlock()
	}
	now = now.Add(away * 3)
	if list := invitations.List(); len(list) != 1 {
		t.Fatalf("while the host waits: %+v", list)
	}

	// The host's page closed: their request ended and none followed
	cancel()
	<-done
	now = now.Add(away / 2)
	if list := invitations.List(); len(list) != 1 {
		t.Fatalf("a moment after, the host may be asking again: %+v", list)
	}
	now = now.Add(away)
	if list := invitations.List(); len(list) != 0 {
		t.Fatalf("after the host left: %+v", list)
	}
	// Still theirs for a while, for a host who comes back, and offered again once they do
	invitations.WaitForAnswer(context.Background(), code, "host", time.Millisecond)
	if list := invitations.List(); len(list) != 1 || list[0].Code != code {
		t.Fatalf("after the host came back: %+v", list)
	}
}

func TestNormalize(t *testing.T) {
	for typed, kept := range map[string]string{"ab cd ef": "ABCDEF", " 0abc d ": "0ABCD", "oabcd": "0ABCD"} {
		if got := Normalize(typed); got != kept {
			t.Errorf("Normalize(%q) = %q, want %q", typed, got, kept)
		}
	}
}

// A guest who found a game and went without answering gives it back, for someone else to join at once
func TestGuestGivesBack(t *testing.T) {
	invitations := New()
	code, _ := invitations.Open("host", Invitation{Host: "host", Offer: "an offer", Title: "Contra"})
	if _, err := invitations.Find(code, guest); err != nil {
		t.Fatal(err)
	}
	if _, err := invitations.Find(code, other); !errors.Is(err, ErrJoining) {
		t.Fatalf("found while held: %v", err)
	}
	// Someone else can't give it back for them, nor take it away
	invitations.Close(code, other.ID)
	if _, err := invitations.Find(code, other); !errors.Is(err, ErrJoining) {
		t.Fatalf("given back by someone else: %v", err)
	}
	invitations.Close(code, guest.ID)
	if _, err := invitations.Find(code, other); err != nil {
		t.Fatalf("not given back: %v", err)
	}
	if len(invitations.List()) != 1 {
		t.Fatal("the host's invitation went with the guest")
	}
}
