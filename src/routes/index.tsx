import { createFileRoute } from "@tanstack/react-router";
import { ResearchDesk } from "@/components/desk/ResearchDesk";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Kalshi Edge Research Desk — live 15-minute signals" },
      { name: "description", content: "Read-only research desk for Kalshi 15-minute crypto and commodity markets: live signed Kalshi quotes, exchange composite prices, model probabilities and a verifiable prediction log." },
      { property: "og:title", content: "Kalshi Edge Research Desk" },
      { property: "og:description", content: "Live Kalshi 15-minute market evidence, model probabilities, net edge after fees and a track record graded on official settlement." },
      { property: "og:type", content: "website" },
      { property: "og:image", content: "https://verifiable-forecast-horizon.lovable.app/og-card.svg" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:image", content: "https://verifiable-forecast-horizon.lovable.app/og-card.svg" },
    ],
  }),
  component: () => <ResearchDesk section="home" />,
});

