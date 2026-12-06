package jsnum

import (
	"math"
	"testing"
)

// As Number() in a browser reads each text
func TestNumber(t *testing.T) {
	for text, want := range map[string]float64{
		"": 0, "  ": 0, "8080": 8080, " 8080 ": 8080, "\u00a08\u3000": 8, "8080.9": 8080.9, "8e3": 8000, "-2.5": -2.5,
		".5": 0.5, "5.": 5, "+7": 7, "010": 10, "0x1f40": 8000, "0X10": 16, "0o17": 15, "0b101": 5,
		"Infinity": math.Inf(1), "-Infinity": math.Inf(-1), "1e400": math.Inf(1),
		"0xffffffffffffffffff": 4722366482869645213696,
	} {
		if got := Number(text); got != want {
			t.Errorf("Number(%q) = %v, want %v", text, got, want)
		}
	}
	for _, text := range []string{
		"abc", "80 80", "1_000", "inf", "infinity", "NaN", "0x", "0x1p3", "-0x10", "0x_1", "1e", "e5", ".", "1.2.3",
		"0b2", "0x1g",
	} {
		if got := Number(text); !math.IsNaN(got) {
			t.Errorf("Number(%q) = %v, want NaN", text, got)
		}
	}
}

func TestWhole(t *testing.T) {
	for text, want := range map[string]int{"8.9": 8, "-8.9": -8, "0x10": 16, "": 0} {
		if got, ok := Whole(text); !ok || got != want {
			t.Errorf("Whole(%q) = %d, %v, want %d", text, got, ok, want)
		}
	}
	for _, text := range []string{"abc", "Infinity", "1e300"} {
		if _, ok := Whole(text); ok {
			t.Errorf("Whole(%q) is a number", text)
		}
	}
}
