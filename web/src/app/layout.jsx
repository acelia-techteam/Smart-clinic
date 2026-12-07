import '@/styles/tokens.css';
import '@/styles/globals.css';
import { AppProvider } from '@/context/AppContext';

export const metadata = {
  title: 'Smart Clinic OS — Healthcare Operations, Smart Queue & EHR Platform',
  description:
    'Unified outpatient clinic operating system featuring real-time Smart Queue & Traffic Intelligence, 60-second digital prescriptions, multi-branch operations, and verified home healthcare.',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-theme="light">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap"
        />
      </head>
      <body>
        <a href="#main-content" className="skipLink">
          Skip to main content
        </a>
        <AppProvider>{children}</AppProvider>
      </body>
    </html>
  );
}
