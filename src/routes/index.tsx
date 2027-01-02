import { createFileRoute } from "@tanstack/react-router";
import { workspaceSeo } from "@/lib/desk/seo";
import { ResearchDesk } from "@/components/desk/ResearchDesk";

export const Route = createFileRoute("/")({
  head: () => ({
    links: workspaceSeo("home").links,
    meta: [
      ...workspaceSeo("home").meta,
      { title: "Horizon Observatory | Kalshi Research" },
      { name: "description", content: "Read-only research desk for Kalshi 15-minute crypto and commodity markets: live signed Kalshi quotes, exchange composite prices, model estimates and a settlement-scored research log." },
      { property: "og:title", content: "Horizon Observatory" },
      { property: "og:description", content: "Live Kalshi 15-minute market evidence, model probabilities, net edge after fees and a track record graded on official settlement." },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "https://horizon-observatory.onrender.com/og-card.png" },
      { property: "og:image:alt", content: "Horizon Observatory — paper research only" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { name: "twitter:image", content: "https://horizon-observatory.onrender.com/og-card.png" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: () => <ResearchDesk section="home" />,
});

