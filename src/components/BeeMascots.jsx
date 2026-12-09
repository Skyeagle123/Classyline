import React, { useEffect, useRef, useState } from "react";

function Greeting() {
  const audio = useRef(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const player = audio.current;
    return () => {
      player?.pause();
    };
  }, []);
  async function toggleAudio() {
    const player = audio.current;
    if (!player) return;
    setError("");
    if (!player.paused) {
      player.pause();
      return;
    }
    try {
      player.currentTime = 0;
      await player.play();
    } catch {
      setPlaying(false);
      setError("ما اشتغل الصوت. جرّب كبسة تانية.");
    }
  }
  return (
    <aside className="bee-mascots" aria-label="زينة ونحّول" dir="rtl">
      <div className="bee-speech">
        <p>ماذا تريدين أن تتسوّقي اليوم يا زينة؟</p>
        <button
          type="button"
          onClick={toggleAudio}
          aria-label={playing ? "إيقاف صوت نحّول" : "اسمع نحّول"}
          aria-pressed={playing}
        >
          <span aria-hidden="true">{playing ? "⏸" : "▶"}</span>{" "}
          {playing ? "إيقاف الصوت" : "اسمع نحّول"}
        </button>
        {error && <small role="status">{error}</small>}
      </div>
      <img
        src="/mascots/zina-nahoul.webp"
        alt="نحّول يتحدّث مع زينة"
        width="480"
        height="439"
        draggable="false"
      />
      <audio
        ref={audio}
        src="/mascots/nahoul-greeting.mp3"
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => {
          setPlaying(false);
          setError("الصوت مش متاح حالياً.");
        }}
      />
    </aside>
  );
}

export default function BeeMascots({ enabled = false, disabled = false }) {
  return enabled && !disabled ? <Greeting /> : null;
}
