R=repos/sem2025ger/azchat-chess; sha=$(git rev-parse HEAD); sleep 25
for i in $(seq 34); do L=$(gh api "$R/actions/runs?head_sha=$sha" --jq '.workflow_runs[]|select(.name|test("Temporary"))|"\(.id) \(.status) \(.conclusion)"'); echo $L | grep -q completed && break; sleep 15; done; echo $L
j=$(gh api $R/actions/runs/${L%% *}/jobs --jq '.jobs[0].id'); gh api $R/actions/runs/${L%% *}/jobs --jq '.jobs[0].steps[]|"\(.name): \(.conclusion)"'; gh api $R/actions/jobs/$j/logs | sed 's/^[^ ]* //' | grep -v "36;1m" > /home/claude/e2e.log; tail -45 /home/claude/e2e.log | cut -c1-300
