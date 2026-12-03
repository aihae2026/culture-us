"use client";
import { forwardRef, useImperativeHandle, useRef, useState } from "react";

export type AudioHandle = { seek: (sec: number) => void };

const fmt = (s: number) => {
  s = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const AudioPlayer = forwardRef<AudioHandle, { src: string | null }>(function AudioPlayer({ src }, ref) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);

  useImperativeHandle(ref, () => ({
    seek: (sec: number) => {
      const a = audioRef.current;
      if (a) { a.currentTime = sec; a.play().catch(() => {}); }
    },
  }));

  if (!src) {
    return <div className="text-[13px] text-[#A69C95] py-2">음성 파일이 아직 연결되지 않았어요.</div>;
  }

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) a.play(); else a.pause();
  };
  const seekBar = (e: React.MouseEvent<HTMLDivElement>) => {
    const a = audioRef.current;
    if (!a || !dur) return;
    const rect = e.currentTarget.getBoundingClientRect();
    a.currentTime = ((e.clientX - rect.left) / rect.width) * dur;
  };

  return (
    <div className="flex items-center gap-4">
      <audio
        ref={audioRef} src={src} preload="metadata"
        onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
        onTimeUpdate={() => setCur(audioRef.current?.currentTime ?? 0)}
        onLoadedMetadata={() => setDur(audioRef.current?.duration ?? 0)}
        className="hidden"
      />
      <button onClick={toggle} aria-label={playing ? "일시정지" : "재생"}
        className="w-[48px] h-[48px] rounded-full bg-[#FF7A5C] hover:bg-[#F2603F] transition flex items-center justify-center shrink-0"
        style={{ boxShadow: "0 6px 16px rgba(255,122,92,0.35)" }}>
        {playing
          ? <svg width="20" height="20" viewBox="0 0 24 24" fill="#fff"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
          : <svg width="20" height="20" viewBox="0 0 24 24" fill="#fff"><path d="M8 5v14l11-7z" /></svg>}
      </button>
      <div className="flex-grow">
        <div onClick={seekBar} className="h-2.5 bg-[#F4ECE4] rounded-full cursor-pointer relative">
          <div className="h-full bg-[#FF7A5C] rounded-full" style={{ width: `${dur ? (cur / dur) * 100 : 0}%` }} />
        </div>
      </div>
      <span className="text-[13px] text-[#8A817C] tabular-nums shrink-0">{fmt(cur)} / {fmt(dur)}</span>
    </div>
  );
});

export default AudioPlayer;
