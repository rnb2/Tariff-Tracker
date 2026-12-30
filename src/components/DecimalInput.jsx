import { useState } from 'react';
import { normalizeDecimalInput } from '../utils';

// Text field for amounts and meter readings: no spinner arrows, no scroll-wheel changes,
// accepts both "," and "." and opens the numeric keypad on phones.
export default function DecimalInput({ value, onChange, ...props }) {
  // Typed text is kept while focused, so "4." survives parents that store numbers.
  const [text, setText] = useState(null);

  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={text ?? value}
      onFocus={(e) => {
        setText(String(value));
        e.target.select();
      }}
      onBlur={() => setText(null)}
      onChange={(e) => {
        const next = normalizeDecimalInput(e.target.value);
        if (next === null) return;
        setText(next);
        onChange(next);
      }}
    />
  );
}
