#!/bin/sh
# tools/install-training-cron.sh — install (or refresh) the bot-training job on the game box. Idempotent.
#
#   every 2 hours (minute 0)  export + prune + train, as www so var/training.db / botPrior.json keep their owner
#   the job skips itself (with a log line) while a match is running
#
# Run as root on the box:  sh tools/install-training-cron.sh
# Uninstall:               crontab -l | grep -v '# sp-bot-training' | crontab -
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
TAG='# sp-bot-training'
NODE=${NODE_BIN:-$(command -v node)}
# runuser keeps the training DB and the published prior owned by www (a root-owned -wal would freeze the recorder)
RUNAS='runuser -u www --'
if ! command -v runuser >/dev/null 2>&1; then
  echo "[sp] runuser not found; install the job as www yourself:" >&2
  echo "  0 */2 * * * cd $ROOT && nice -n 19 ionice -c3 $NODE tools/train-bot.mjs --auto >> var/training/auto.log 2>&1" >&2
  exit 1
fi
JOB="0 */2 * * * $RUNAS bash -c 'cd $ROOT && nice -n 19 ionice -c3 $NODE tools/train-bot.mjs --auto >> var/training/auto.log 2>&1' $TAG"

if ! command -v crontab >/dev/null 2>&1; then
  echo "[sp] no crontab on this machine; add this to your scheduler instead:" >&2
  echo "  $JOB" >&2
  exit 1
fi
mkdir -p "$ROOT/var/training"
{
  crontab -l 2>/dev/null | grep -v 'sp-bot-training' || true
  echo "$JOB"
} | crontab -
echo "[sp] installed:"
crontab -l | grep 'sp-bot-training'
