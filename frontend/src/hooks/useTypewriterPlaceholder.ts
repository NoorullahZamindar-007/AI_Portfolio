import { useState, useEffect, useRef } from 'react';

export function useTypewriterPlaceholder(
  strings: string[],
  typingSpeed: number = 60,
  deletingSpeed: number = 30,
  delayBetween: number = 2500 // 2.5 seconds hold time
) {
  const [text, setText] = useState('');
  const [index, setIndex] = useState(0);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showCursor, setShowCursor] = useState(true);
  // Respect prefers-reduced-motion, like FluidCursor already does:
  // the placeholder otherwise types, deletes and blinks forever.
  // Reduced-motion visitors get the first prompt as a static
  // placeholder instead.
  const [prefersReducedMotion] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  // Store strings in a ref so changes to the array reference don't reset the typing timer
  const stringsRef = useRef(strings);
  useEffect(() => {
    stringsRef.current = strings;
  }, [strings]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const currentStrings = stringsRef.current;
    if (prefersReducedMotion || currentStrings.length === 0) return;

    const currentFullText = currentStrings[index % currentStrings.length];

    if (!isDeleting) {
      if (text === currentFullText) {
        // Fully typed: wait before deleting
        timer = setTimeout(() => {
          setIsDeleting(true);
        }, delayBetween);
      } else {
        // Typing characters
        timer = setTimeout(() => {
          setText(currentFullText.substring(0, text.length + 1));
        }, typingSpeed);
      }
    } else {
      if (text === '') {
        // Fully deleted: switch to the next text in list. Deferred to
        // a timer like the typing/deleting branches: setting state
        // synchronously in the effect body caused a cascading render.
        timer = setTimeout(() => {
          setIsDeleting(false);
          setIndex((prev) => (prev + 1) % currentStrings.length);
        }, deletingSpeed);
      } else {
        // Deleting characters
        timer = setTimeout(() => {
          setText(currentFullText.substring(0, text.length - 1));
        }, deletingSpeed);
      }
    }

    return () => clearTimeout(timer);
  }, [text, isDeleting, index, typingSpeed, deletingSpeed, delayBetween, prefersReducedMotion]);

  // Blinking animation for the cursor
  useEffect(() => {
    if (prefersReducedMotion) return;
    const cursorInterval = setInterval(() => {
      setShowCursor((prev) => !prev);
    }, 550);
    return () => clearInterval(cursorInterval);
  }, [prefersReducedMotion]);

  if (prefersReducedMotion) {
    return strings[0] ?? '';
  }

  return text + (showCursor ? '|' : ' ');
}
