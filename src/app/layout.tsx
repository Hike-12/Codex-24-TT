import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource/barlow-condensed/latin-900-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "SPIN | Tennis",
  description: "Play 3D tennis with motion controls, challenge a bot or invite a friend.",
};
export const viewport: Viewport = { themeColor: "#F4F8FB", viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
