import * as React from "react";

export function InstagramIcon({ className = "w-4 h-4", ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...props}
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

export function ThreadsIcon({ className = "w-4 h-4", ...props }: React.SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      {...props}
    >
      <path d="M19 12a7 7 0 1 0-2.5 5.4" />
      <path d="M15.5 11.5c0-2.2-1.4-3.5-3.5-3.5-2.1 0-3.5 1.4-3.5 3.5s1.4 3.5 3.5 3.5c1.9 0 3.2-1.1 3.5-3v-1" />
      <path d="M15.5 12v1.2c0 1.4.9 2.3 2 2.3 1.2 0 2-1.1 2-3.5" />
    </svg>
  );
}
