(() => {
  const positionAttribute = "data-adjustimer-disney-position-ms";
  const subtitleAttribute = "data-adjustimer-disney-subtitle";

  const updatePlaybackInfo = () => {
    const player = document.querySelector("disney-web-player");
    if (!player) return;

    const mediaPlayer = player.mediaPlayer;
    const subtitle = mediaPlayer?.mediaPlaybackCriteria?.metadata?.subtitleTts;
    const subtitleText = typeof subtitle === "string" ? subtitle.trim() : "";
    if (!subtitleText) {
      player.removeAttribute(subtitleAttribute);
    } else if (player.getAttribute(subtitleAttribute) !== subtitleText) {
      player.setAttribute(subtitleAttribute, subtitleText);
    }

    const position = mediaPlayer?.timeline?.info?.playheadPositionMs;
    if (!Number.isFinite(position) || position < 0) {
      player.removeAttribute(positionAttribute);
      return;
    }

    const value = String(position);
    if (player.getAttribute(positionAttribute) !== value) {
      player.setAttribute(positionAttribute, value);
    }
  };

  updatePlaybackInfo();
  window.setInterval(updatePlaybackInfo, 500);
})();
