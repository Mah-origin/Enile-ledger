import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Nile Ledger',
  description: 'Personal finance ledger and budget analyzer.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
