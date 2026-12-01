function activateGamingMode() {
  return "🎮 *[GAMING SCENE ACTIVATED]* High performance enabled.";
}

function activateWorkMode() {
  return "💼 *[WORK SCENE ACTIVATED]* Productivity tools ready.";
}

function activateLeavingDeskMode() {
  return "🚶 *[LEAVING DESK SCENE]* Desk sentinel armed.";
}

function activateMovieMode() {
  return "🎬 *[MOVIE SCENE ACTIVATED]* Cinema mode active.";
}

function handleWorkstationSceneCommand(cmd) {
  const clean = (cmd || "").toLowerCase().trim();
  if (clean.includes("gaming mode")) return { message: activateGamingMode() };
  if (clean.includes("work mode")) return { message: activateWorkMode() };
  if (clean.includes("movie mode")) return { message: activateMovieMode() };
  if (clean.includes("leaving desk")) return { message: activateLeavingDeskMode() };
  return null;
}

module.exports = {
  handleWorkstationSceneCommand,
  activateGamingMode,
  activateWorkMode,
  activateLeavingDeskMode,
  activateMovieMode,
};
