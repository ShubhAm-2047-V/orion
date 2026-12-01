let motionCb = null;
let isArmed = false;

function setMotionCallback(cb) {
  motionCb = cb;
}

function armSentinel() {
  isArmed = true;
  return true;
}

function disarmSentinel() {
  isArmed = false;
  return false;
}

function isSentinelArmed() {
  return isArmed;
}

async function handleSentinelCommand(cmd) {
  const clean = (cmd || "").toLowerCase().trim();
  if (/^(?:arm\s+sentinel|enable\s+sentinel|watch\s+desk)\b/i.test(clean)) {
    armSentinel();
    return { message: "🛡️ *[DESK SENTINEL ARMED]* Motion detection active." };
  }
  if (/^(?:disarm\s+sentinel|disable\s+sentinel|stop\s+sentinel)\b/i.test(clean)) {
    disarmSentinel();
    return { message: "🛡️ *[DESK SENTINEL DISARMED]* Motion detection turned off." };
  }
  return null;
}

module.exports = {
  setMotionCallback,
  handleSentinelCommand,
  armSentinel,
  disarmSentinel,
  isSentinelArmed,
};
