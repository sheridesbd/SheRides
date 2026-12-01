import type { MetadataRoute } from "next";

const siteUrl = "https://sherides.online";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/admin-login", "/staff"],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
