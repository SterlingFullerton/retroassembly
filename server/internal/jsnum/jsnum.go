// Package jsnum reads a number from text as JavaScript's Number() does, the way the Node server and zod's
// z.coerce.number() read settings, forms and addresses. Every reader of such text uses it, so "0x10", " 8 ", "1e3" and
// "1_000" mean the same everywhere
package jsnum

import (
	"math"
	"math/big"
	"regexp"
	"strconv"
	"strings"
)

// isSpace is JavaScript's white space and line terminators, which Number() ignores around a number
func isSpace(r rune) bool {
	return strings.ContainsRune("\t\n\v\f\r \u00a0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff", r) ||
		r >= 0x2000 && r <= 0x200a
}

var decimal = regexp.MustCompile(`^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$`)

// Number is JavaScript's Number(text): blank is 0; 0x, 0o and 0b prefixes are hexadecimal, octal and binary, with no
// sign; Infinity may have a sign; anything else that isn't a decimal number, such as "1_000", "inf" or "0x1p3", is NaN
func Number(text string) float64 {
	trimmed := strings.TrimFunc(text, isSpace)
	if trimmed == "" {
		return 0
	}
	if len(trimmed) > 2 && trimmed[0] == '0' {
		bases := map[byte]int{'x': 16, 'X': 16, 'o': 8, 'O': 8, 'b': 2, 'B': 2}
		if base, ok := bases[trimmed[1]]; ok {
			digits := trimmed[2:]
			if strings.ContainsAny(digits, "+-_") {
				return math.NaN()
			}
			n, ok := new(big.Int).SetString(digits, base)
			if !ok {
				return math.NaN()
			}
			value, _ := new(big.Float).SetInt(n).Float64()
			return value
		}
	}
	switch trimmed {
	case "Infinity", "+Infinity":
		return math.Inf(1)
	case "-Infinity":
		return math.Inf(-1)
	}
	if !decimal.MatchString(trimmed) {
		return math.NaN()
	}
	// Too large a number is Infinity in JavaScript too, which ParseFloat gives along with its error
	n, err := strconv.ParseFloat(trimmed, 64)
	if err != nil && !math.IsInf(n, 0) {
		return math.NaN()
	}
	return n
}

// Whole is Math.trunc(Number(text)), and whether that's a finite number
func Whole(text string) (int, bool) {
	n := Number(text)
	if math.IsNaN(n) || math.IsInf(n, 0) || math.Abs(n) > 1<<53 {
		return 0, false
	}
	return int(math.Trunc(n)), true
}
