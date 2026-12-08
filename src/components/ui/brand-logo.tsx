import Image from "next/image";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  align?: "left" | "center";
  className?: string;
}

/**
 * Renders the official `/public/logo.png` asset with object-fit: contain,
 * preserving its original aspect ratio and proportional safe padding without cropping.
 */
export function BrandLogo({
  size = "md",
  align = "left",
  className,
}: BrandLogoProps) {
  const heightClasses = {
    sm: "h-7",
    md: "h-8 sm:h-9",
    lg: "h-11 sm:h-12",
  };

  return (
    <span
      className={cn(
        "relative inline-flex items-center shrink-0 py-0.5",
        align === "center" ? "justify-center" : "justify-start",
        heightClasses[size],
        className
      )}
    >
      <Image
        src="/logo.png"
        alt="BOBFESS"
        width={1566}
        height={513}
        className="h-full w-auto object-contain"
        priority
      />
    </span>
  );
}
