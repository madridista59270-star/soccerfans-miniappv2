import "./globals.css";
import Script from "next/script";

export const metadata = {
  title: "SoccerFans V3 • Ultimate Premium",
  description: "Boutique Telegram de maillots"
};

export default function RootLayout({ children }) {
  return (
    <html lang="fr">
      <body><Script src="https://telegram.org/js/telegram-web-app.js" strategy="beforeInteractive" />{children}</body>
    </html>
  );
}
