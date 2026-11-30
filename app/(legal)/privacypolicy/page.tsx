import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Privacy Policy | AOLMS',
  description: 'How AOLMS handles account, operations, and Google Sheets data.',
};

export default function PrivacyPolicyPage() {
  return (
    <>
      <h1 className="text-3xl font-bold">Privacy Policy</h1>
      <p>AOLMS helps authorized teams manage projects, service orders, technician assignments, equipment, and related operational records. This policy describes how AOLMS handles information when you use the portal.</p>

      <section>
        <h2>Account and operations data</h2>
        <p>AOLMS processes your account email, profile, role, and sign-in session to authenticate you and control access. The portal stores information you or your organization enter, including project and ticket details, technician assignments and submissions, inventory records, and attachments. It uses these records to run workflows, track changes, and troubleshoot issues.</p>
      </section>

      <section>
        <h2>Google account and spreadsheet access</h2>
        <p>When an authorized user connects a Google account, AOLMS receives the account email and Google account identifier to identify the connection. AOLMS requests Google Drive metadata access to identify and validate spreadsheets, and Google Sheets access to read and update configured spreadsheets. It reads sheet names, columns, and cell values to map and synchronize project records. It sends eligible AOLMS edits to Google to update those sheets. Scheduled sync can run while you are signed out of AOLMS.</p>
        <p>AOLMS stores Google access and refresh tokens encrypted in its server database. Imported spreadsheet values, sync history, and proposed changes may be stored in AOLMS so authorized users can review and manage the synchronization.</p>
      </section>

      <section>
        <h2>How information is shared</h2>
        <p>Authorized users in your organization can access operational records according to their roles. AOLMS uses service providers for hosting, authentication, and data storage. When sync writes data to a Google spreadsheet, Google and people with access to that spreadsheet can receive the updated values according to the sheet’s sharing settings.</p>
        <p>AOLMS uses Google user data to provide the spreadsheet integration and does not sell it or use it for advertising. AOLMS’s use and transfer of information received from Google APIs adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including its Limited Use requirements.</p>
      </section>

      <section>
        <h2>Disconnecting Google and requesting deletion</h2>
        <p>The account connector or an administrator can choose <strong>Remove account</strong> under <strong>Configuration → Google Account</strong>. AOLMS deletes its stored Google tokens and attempts to revoke access with Google. You can also revoke access from your <a href="https://myaccount.google.com/connections">Google Account connections</a>.</p>
        <p>Disconnecting preserves existing AOLMS records, including synced data and logs, and leaves data already written to Google Sheets in those sheets. To request access, correction, or deletion of your information, contact your organization’s AOLMS administrator or email <a href="mailto:support@aolms.com">support@aolms.com</a>. Records may be retained to meet operational, security, or legal obligations.</p>
      </section>
    </>
  );
}
