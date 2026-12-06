type Colorway = "yellow" | "black" | "teal";

const fills: Record<Colorway, { body: string; limb: string }> = {
  yellow: { body: "#F5C518", limb: "#E0B000" },
  black: { body: "#1A1A1A", limb: "#0F0F0F" },
  teal: { body: "#2EC4B6", limb: "#24A99C" },
};

export function CharacterFigure({
  colorway = "yellow",
  className = "",
}: {
  colorway?: Colorway;
  className?: string;
}) {
  const c = fills[colorway];
  return (
    <svg
      viewBox="0 0 200 240"
      className={className}
      role="img"
      aria-label={`Dev Assistant personagem ${colorway}`}
    >
      <ellipse cx="100" cy="228" rx="48" ry="8" fill="#000" opacity="0.12" />
      <path
        fill={c.body}
        d="M100 12c42 0 76 32 76 84 0 48-24 84-56 102l-20 14-20-14C48 180 24 144 24 96 24 44 58 12 100 12z"
      />
      <ellipse cx="68" cy="120" rx="14" ry="10" fill={c.limb} />
      <ellipse cx="132" cy="120" rx="14" ry="10" fill={c.limb} />
      <ellipse cx="78" cy="198" rx="16" ry="22" fill={c.body} />
      <ellipse cx="122" cy="198" rx="16" ry="22" fill={c.body} />
      <rect x="52" y="88" width="96" height="52" rx="26" fill="#0B0D10" />
      <circle cx="78" cy="114" r="11" fill="#fff" />
      <path fill="#0B0D10" d="M78 114l10-6v12z" />
      <circle cx="122" cy="114" r="11" fill="#fff" />
      <path fill="#0B0D10" d="M122 114l10-6v12z" />
    </svg>
  );
}

export function BrandMark({ className = "" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 64 72"
      className={className}
      role="img"
      aria-label="Dev Assistant"
    >
      <path
        fill="currentColor"
        d="M32 2c14 0 26 10 26 28 0 16-8 28-20 34l-6 4-6-4C14 58 6 46 6 30 6 12 18 2 32 2z"
      />
      <rect x="16" y="26" width="32" height="18" rx="9" fill="#f3f2ee" />
      <circle cx="26" cy="35" r="3.5" fill="#1ad4c5" />
      <circle cx="38" cy="35" r="3.5" fill="#1ad4c5" />
    </svg>
  );
}