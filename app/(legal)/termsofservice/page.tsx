import Link from 'next/link';
import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Terms of Service | AOLMS',
  description: 'Terms for using the AOLMS operations portal.',
};

export default function TermsOfServicePage() {
  return (
    <>
      <h1 className="text-3xl font-bold">Terms of Service</h1>
      <p>These terms govern your use of AOLMS, an operations portal for authorized administrators, controllers, and technicians. By using AOLMS, you agree to these terms.</p>

      <section>
        <h2>Accounts and access</h2>
        <p>Use AOLMS for work your organization has authorized. Keep your sign-in credentials secure, use your own account, and report suspected unauthorized access to your administrator. Your organization manages your role and may change or revoke your access.</p>
      </section>

      <section>
        <h2>Acceptable use and submitted data</h2>
        <p>Only upload, edit, or share records you have permission to handle. Check that the records you submit are accurate and use them in accordance with your organization’s policies and applicable law. Do not bypass access controls, access another user’s account without authorization, or interfere with the service.</p>
      </section>

      <section>
        <h2>Google Sheets integration</h2>
        <p>Connect only a Google account and spreadsheets you are authorized to use for AOLMS. By enabling sync for a spreadsheet, you authorize AOLMS to read its configured data and write eligible updates, including through scheduled sync. Review the spreadsheet’s sharing settings before enabling sync. Google services are subject to <a href="https://policies.google.com/terms">Google’s Terms of Service</a>.</p>
      </section>

      <section>
        <h2>Availability and sync accuracy</h2>
        <p>Maintenance, service interruptions, revoked Google permissions, and spreadsheet changes can delay or interrupt synchronization. Review sync status and verify records before relying on them for operational decisions.</p>
      </section>

      <section>
        <h2>Privacy and contact</h2>
        <p>Read the <Link href="/privacypolicy">Privacy Policy</Link> for details on how AOLMS handles your information. For questions about these terms, contact <a href="mailto:support@aolms.com">support@aolms.com</a>.</p>
      </section>
    </>
  );
}
