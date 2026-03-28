import { useEffect, useLayoutEffect, useRef } from "react";

const scrollMemory = new Map<string, number>();

function readStoredScroll(key: string) {
  if (scrollMemory.has(key)) {
    return scrollMemory.get(key) ?? 0;
  }

  if (typeof window === "undefined") {
    return 0;
  }

  const rawValue = window.sessionStorage.getItem(`scroll:${key}`);
  const parsedValue = rawValue ? Number(rawValue) : 0;

  return Number.isFinite(parsedValue) ? parsedValue : 0;
}

function writeStoredScroll(key: string, value: number) {
  scrollMemory.set(key, value);

  if (typeof window !== "undefined") {
    window.sessionStorage.setItem(`scroll:${key}`, String(value));
  }
}

export function usePersistentScroll<T extends HTMLElement>(key: string) {
  const elementRef = useRef<T | null>(null);

  useLayoutEffect(() => {
    const node = elementRef.current;

    if (!node) {
      return;
    }

    const restoreScroll = () => {
      node.scrollTop = readStoredScroll(key);
    };

    restoreScroll();

    const frameOne = window.requestAnimationFrame(restoreScroll);
    const frameTwo = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(restoreScroll);
    });

    return () => {
      window.cancelAnimationFrame(frameOne);
      window.cancelAnimationFrame(frameTwo);
      writeStoredScroll(key, node.scrollTop);
    };
  }, [key]);

  useEffect(() => {
    const node = elementRef.current;

    if (!node) {
      return;
    }

    const handleScroll = () => {
      writeStoredScroll(key, node.scrollTop);
    };

    node.addEventListener("scroll", handleScroll, { passive: true });

    return () => {
      node.removeEventListener("scroll", handleScroll);
    };
  }, [key]);

  return elementRef;
}
