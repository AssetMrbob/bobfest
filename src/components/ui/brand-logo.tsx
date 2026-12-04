import Image from "next/image";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  size?: "sm" | "md" | "lg";
  align?: "left" | "center";
  className?: string;
}

/**
 * Renders the official `/public/logo.png` asset cleanly by cropping only its
 * surrounding transparent 2000x2000 canvas padding while preserving the full wordmark.
 */
export function BrandLogo({
  size = "md",
  align = "left",
  className,
}: BrandLogoProps) {
  const containerSizes = {
    sm: "h-7 w-[142px]",
    md: "h-8 w-[176px] sm:w-[192px]",
    lg: "h-10 w-[220px] sm:w-[240px]",
  };

  const imageSizes = {
    sm: "w-[156px]",
    md: "w-[192px] sm:w-[210px]",
    lg: "w-[240px] sm:w-[260px]",
  };

  return (
    <span
      className={cn(
        "relative inline-flex items-center overflow-hidden shrink-0",
        align === "center" ? "justify-center" : "justify-start",
        containerSizes[size],
        className
      )}
    >
      <Image
        src="/logo.png"
        alt="Kampung Inggris Fess"
        width={260}
        height={260}
        className={cn("h-auto max-w-none shrink-0 object-contain", imageSizes[size])}
        priority
      />
    </span>
  );
}
