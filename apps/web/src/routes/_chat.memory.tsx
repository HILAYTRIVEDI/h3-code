import { createFileRoute } from "@tanstack/react-router";

import { MemoryPage } from "../components/brain/MemoryPage";

export const Route = createFileRoute("/_chat/memory")({
  component: MemoryPage,
});
