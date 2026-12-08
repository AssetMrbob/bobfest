import type { MetadataRoute } from "next";
import { getCanonicalAppUrl } from "@/lib/constants";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getCanonicalAppUrl();

  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin/", "/track/", "/api/"],
    },
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
