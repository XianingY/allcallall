package agent

import (
	"strings"
	"unicode"
)

type GroundingCheckResponse struct {
	Grounded          bool     `json:"grounded"`
	UnsupportedClaims []string `json:"unsupported_claims"`
	Coverage          float64  `json:"coverage"`
}

var groundingStopwords = map[string]struct{}{
	"的": {}, "了": {}, "是": {}, "在": {}, "我": {}, "有": {}, "和": {},
	"就": {}, "不": {}, "人": {}, "都": {}, "一": {}, "一个": {}, "上": {},
	"也": {}, "很": {}, "到": {}, "说": {}, "要": {}, "去": {}, "你": {},
	"会": {}, "着": {}, "没有": {}, "看": {}, "好": {}, "自己": {}, "这": {},
	"a": {}, "an": {}, "the": {}, "and": {}, "or": {}, "of": {}, "to": {},
	"in": {}, "on": {}, "for": {}, "is": {}, "are": {}, "be": {}, "with": {},
}

func checkGrounding(answer string, citations []RetrievedContextChunk) GroundingCheckResponse {
	tokens := tokenizeGroundingText(answer)

	var evidenceBuilder strings.Builder
	for _, chunk := range citations {
		evidenceBuilder.WriteString(retrievedChunkContent(chunk))
		evidenceBuilder.WriteString(" ")
	}
	evidence := strings.ToLower(evidenceBuilder.String())

	if len(tokens) == 0 {
		return GroundingCheckResponse{
			Grounded:          false,
			UnsupportedClaims: []string{"empty_answer"},
			Coverage:          0,
		}
	}

	coveredCount := 0
	for _, token := range tokens {
		if strings.Contains(evidence, token) {
			coveredCount++
		}
	}

	coverage := float64(coveredCount) / float64(len(tokens))
	grounded := len(citations) > 0 && coverage >= 0.2

	var unsupported []string
	if !grounded {
		unsupported = append(unsupported, "answer lacks enough overlap with supplied citations")
	}

	return GroundingCheckResponse{
		Grounded:          grounded,
		UnsupportedClaims: unsupported,
		Coverage:          coverage,
	}
}

// tokenizeGroundingText extracts ASCII/Unicode words and CJK bigrams/unigrams
// without requiring an external dictionary file on disk.
func tokenizeGroundingText(input string) []string {
	var tokens []string
	var word strings.Builder
	var cjk []rune

	emit := func(tok string) {
		tok = strings.ToLower(strings.TrimSpace(tok))
		if tok == "" || isStopword(tok) {
			return
		}
		tokens = append(tokens, tok)
	}
	flushWord := func() {
		if word.Len() > 0 {
			emit(word.String())
			word.Reset()
		}
	}
	flushCJK := func() {
		if len(cjk) == 0 {
			return
		}
		if len(cjk) == 1 {
			emit(string(cjk))
		} else {
			for i := 0; i+2 <= len(cjk); i++ {
				emit(string(cjk[i : i+2]))
			}
		}
		cjk = cjk[:0]
	}

	for _, r := range input {
		if isGroundingCJKRune(r) {
			flushWord()
			cjk = append(cjk, r)
			continue
		}
		flushCJK()
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			word.WriteRune(unicode.ToLower(r))
			continue
		}
		flushWord()
	}
	flushWord()
	flushCJK()
	return tokens
}

func isGroundingCJKRune(r rune) bool {
	return (r >= 0x3400 && r <= 0x4DBF) ||
		(r >= 0x4E00 && r <= 0x9FFF) ||
		(r >= 0xF900 && r <= 0xFAFF)
}

func isStopword(token string) bool {
	if _, ok := groundingStopwords[token]; ok {
		return true
	}
	return false
}
