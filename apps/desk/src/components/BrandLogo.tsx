import brandLogoUrl from "@/assets/brand-logo.png";

/** Marca do header — PNG colorido (mascote 3D). */
export function BrandLogo({
  className = "",
  title = "Dev Assistant",
}: {
  className?: string;
  title?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- Vite desk; asset local
    <img
      src={brandLogoUrl}
      alt={title}
      title={title}
      draggable={false}
      className={`inline-block shrink-0 object-contain ${className}`}
    />
  );
}
