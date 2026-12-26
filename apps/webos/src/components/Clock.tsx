import { useEffect, useState } from 'react';

export function Clock({ className }: { className?: string }) {
  const [time, setTime] = useState(() => new Date());
  useEffect(() => {
    const timer = setTimeout(() => setTime(new Date()), 60000 - (Date.now() % 60000));
    return () => clearTimeout(timer);
  }, [time]);
  return <time className={className}>{time.toTimeString().slice(0, 5)}</time>;
}
