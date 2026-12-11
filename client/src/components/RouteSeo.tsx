import { useEffect } from "react";
import { Outlet, useLocation } from "react-router-dom";

interface RouteSeoMeta {
  title: string;
  description: string;
  robots: "index, follow" | "noindex, nofollow";
}

const SITE_NAME = "ARadhana";
const CANONICAL_ORIGIN = "https://aradhana.siggold.com";
const DEFAULT_DESCRIPTION =
  "Explore Nepal's heritage landmarks and campuses with ARadhana: GPS-guided augmented reality checkpoints, interactive 3D sculptures, stories, quizzes, badges, and rewards.";

function resolveRouteSeo(pathname: string): RouteSeoMeta {
  if (pathname === '/onboarding') return { title: `Complete your profile | ${SITE_NAME}`, description: 'Complete your ARadhana explorer profile.', robots: 'noindex, nofollow' };
  if (pathname === "/login") {
    return {
      title: `Sign In | ${SITE_NAME}`,
      description:
        "Sign in to ARadhana with email or Google to start GPS-guided augmented reality heritage tours and earn badges and rewards.",
      robots: "index, follow",
    };
  }
  if (pathname === "/register") {
    return {
      title: `Join ARadhana | ${SITE_NAME}`,
      description:
        "Create your free ARadhana account to explore Nepal's heritage landmarks in augmented reality, complete quizzes, and collect rewards.",
      robots: "index, follow",
    };
  }
  if (pathname === "/privacy-policy") {
    return {
      title: `Privacy Policy | ${SITE_NAME}`,
      description:
        "Learn how ARadhana handles account information, GPS location, camera, and orientation sensors during heritage tours.",
      robots: "index, follow",
    };
  }
  if (pathname === "/dashboard") {
    return {
      title: `Dashboard | ${SITE_NAME}`,
      description: "Track your heritage tour progress, earned badges, reward points, and leaderboard rank.",
      robots: "noindex, nofollow",
    };
  }
  if (pathname === "/explore") {
    return {
      title: `AR Pathfinder | ${SITE_NAME}`,
      description: "Follow GPS-guided heritage checkpoints and reveal augmented reality photos, videos, and 3D sculptures.",
      robots: "noindex, nofollow",
    };
  }
  if (pathname.startsWith("/quiz/")) {
    return {
      title: `Heritage Quiz | ${SITE_NAME}`,
      description: "Complete your landmark quiz to test your heritage knowledge and earn bonus reward points.",
      robots: "noindex, nofollow",
    };
  }
  if (pathname === "/redeem") {
    return {
      title: `Redeem Rewards | ${SITE_NAME}`,
      description: "Redeem your earned ARadhana heritage points for rewards and view your points ledger.",
      robots: "noindex, nofollow",
    };
  }
  if (pathname === "/profile") {
    return {
      title: `My Profile | ${SITE_NAME}`,
      description: "Manage your ARadhana explorer profile, avatar, earned milestones, and completed heritage trips.",
      robots: "noindex, nofollow",
    };
  }
  if (pathname === "/people") {
    return {
      title: `Leaderboard & Explorers | ${SITE_NAME}`,
      description: "Discover fellow ARadhana heritage explorers and check top scores on the leaderboard.",
      robots: "noindex, nofollow",
    };
  }
  if (pathname.startsWith("/people/")) {
    return {
      title: `Explorer Profile | ${SITE_NAME}`,
      description: "View a fellow ARadhana explorer's completed heritage tours and milestones.",
      robots: "noindex, nofollow",
    };
  }
  if (pathname === "/settings") {
    return {
      title: `Settings | ${SITE_NAME}`,
      description: "Manage your ARadhana account preferences, theme, and password settings.",
      robots: "noindex, nofollow",
    };
  }
  if (pathname === "/admin") {
    return {
      title: `Admin Dashboard | ${SITE_NAME}`,
      description: "ARadhana administrator analytics and tour management overview.",
      robots: "noindex, nofollow",
    };
  }
  if (pathname === "/admin/users") {
    return {
      title: `Manage Users | ${SITE_NAME}`,
      description: "Manage ARadhana visitor accounts, verification, and status.",
      robots: "noindex, nofollow",
    };
  }
  if (pathname === "/admin/waypoint-logger") {
    return {
      title: `Waypoint Logger | ${SITE_NAME}`,
      description: "Create and log GPS heritage destinations, checkpoints, and AR media.",
      robots: "noindex, nofollow",
    };
  }
  return {
    title: `${SITE_NAME} — Explore, Discover & Augment Heritage Tours`,
    description: DEFAULT_DESCRIPTION,
    robots: "index, follow",
  };
}

function upsertMeta(attr: "name" | "property", key: string, content: string): void {
  let tag = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attr, key);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}

function upsertCanonical(href: string): void {
  let link = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!link) {
    link = document.createElement("link");
    link.setAttribute("rel", "canonical");
    document.head.appendChild(link);
  }
  link.setAttribute("href", href);
}

export default function RouteSeoLayout() {
  const { pathname } = useLocation();

  useEffect(() => {
    const seo = resolveRouteSeo(pathname);
    const canonicalUrl = `${CANONICAL_ORIGIN}${pathname === "/" ? "/" : pathname}`;

    document.title = seo.title;
    upsertMeta("name", "description", seo.description);
    upsertMeta("name", "robots", seo.robots);
    upsertMeta("property", "og:title", seo.title);
    upsertMeta("property", "og:description", seo.description);
    upsertMeta("property", "og:url", canonicalUrl);
    upsertMeta("name", "twitter:title", seo.title);
    upsertMeta("name", "twitter:description", seo.description);
    upsertCanonical(canonicalUrl);
  }, [pathname]);

  return <Outlet />;
}
