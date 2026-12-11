package auth

import (
	"database/sql"
	"testing"
)

func TestSwitchLockDefaultsToAdminsOnly(t *testing.T) {
	chosen := func(value int64) sql.NullInt64 { return sql.NullInt64{Int64: value, Valid: true} }
	for _, test := range []struct {
		role   string
		chosen sql.NullInt64
		want   bool
	}{
		{role: RoleAdmin, want: true},
		{role: RoleContributor},
		{role: RolePlayer},
		{role: "user"},
		{role: RoleAdmin, chosen: chosen(0)},
		{role: RolePlayer, chosen: chosen(1), want: true},
		{role: RoleContributor, chosen: chosen(1), want: true},
	} {
		if got := switchLocked(test.role, test.chosen); got != test.want {
			t.Errorf("%s with %+v: locked %v", test.role, test.chosen, got)
		}
	}
}
