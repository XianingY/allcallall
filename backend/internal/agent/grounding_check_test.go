package agent

import (
	"testing"

	"github.com/allcallall/backend/internal/models"
)

func TestCheckGroundingCJKAndEnglishWithoutExternalDict(t *testing.T) {
	citations := []RetrievedContextChunk{
		{Chunk: models.AgentContextChunk{Content: "项目上线计划定于周五下午完成灰度发布和监控告警验收。Project release schedule is Friday."}},
	}

	grounded := checkGrounding("项目上线计划将在周五完成灰度发布。", citations)
	if !grounded.Grounded || grounded.Coverage < 0.2 {
		t.Fatalf("expected CJK answer to be grounded, got %+v", grounded)
	}

	ungrounded := checkGrounding("量子计算芯片已经量产并替代了全部数据库集群。", citations)
	if ungrounded.Grounded {
		t.Fatalf("expected unrelated CJK answer to be ungrounded, got %+v", ungrounded)
	}

	empty := checkGrounding("   ", citations)
	if empty.Grounded || len(empty.UnsupportedClaims) == 0 {
		t.Fatalf("expected empty answer to be ungrounded, got %+v", empty)
	}
}
