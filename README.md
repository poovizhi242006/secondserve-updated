# SecondServe — Unused Service Booking Recovery Platform

SecondServe recovers last-minute cancelled appointment slots automatically by matching released openings against a ranked customer waiting list and dispatching time-limited offers with transactional double-booking prevention.

## Three-Tier Architecture
1. **Presentation Layer (`frontend/`)**: Modular HTML5, CSS3 design system, and ES6+ JavaScript across Landing, Business, Customer, and Admin portals with Chart.js analytics.
2. **Application Layer (`backend/`)**: Java 17 target, Spring Boot 3, Spring Security (JWT), REST APIs, and the `AutomaticMatchingEngineService`.
3. **Database Layer**: Persistent file-based H2 for local development, with MySQL available as an optional deployment database.

## Quick Frontend Demo (No Backend Required)
1. Open `frontend/index.html` with VS Code **Live Server** to go directly to `frontend/landing.html`, the SecondServe slot-recovery landing page with the interactive **Live Slot Recovery Simulator**. The previous hospital-network home screen is retained at `frontend/hospital-network.html` for future use.
2. Create business accounts at `frontend/register.html?role=BUSINESS` and customer accounts at `frontend/register.html?role=CUSTOMER`. Sign in through `frontend/business-login.html` or `frontend/login.html` respectively. The shared provider sign-in accepts hospital, doctor, and platform-admin credentials, then routes each account to its own portal. Hospital accounts use the Spring backend for doctor invitations, subscriptions, and appointment access.
3. Use the one-time admin setup link to create the single administrator account; public registration cannot create another admin. Admins can sign in through the shared provider sign-in page.

The standalone customer and non-doctor demo features still store platform data in browser storage. Those flows are not a production security boundary. Doctor invitations, subscription seat limits, doctor authentication, and doctor appointment responses are enforced by the Spring backend.

### Secure doctor access
Doctors use the shared provider sign-in page at `frontend/business-login.html` and land on the Hospital Overview at `frontend/portals/business/hospital-dashboard.html`, using the existing hospital workspace rather than a separate doctor page. Doctors can use the hospital sidebar pages for their assigned hospital; the API scopes hospital operations to that membership. The sidebar identifies the signed-in doctor, and the required first-sign-in password change remains available. The platform administrator remains on the separate admin portal. `frontend/doctor-access.html` remains the invitation activation page: hospitals authenticate through the backend and submit a doctor profile from Doctors & Staff. The platform admin reviews the profile in Business Verification and can inspect the submitted contact, specialty, and registration details before approving or rejecting it. After approval, the hospital shares the one-time activation link directly; invitation email delivery is not configured. The doctor sets a password and can then sign in. The admin queue and hospital team page refresh review status automatically while open.

Platform admins can also create a doctor account directly from Admin → Doctor Accounts, but must select an active hospital already provisioned in the backend. The hospital signs in once to be provisioned; eligible hospitals with available seats appear in the selector. On the doctor's first sign-in with the temporary password, a required SecondServe-branded prompt asks them to set a new password before appointments load. This password-change step is one-time.

The backend runs locally without installing MySQL: it uses a persistent H2 database at `backend/data/secondserve.mv.db` by default. Keep this file to preserve backend users, invitations, subscriptions, and appointments between restarts. To use MySQL instead, set `SPRING_DATASOURCE_URL`, `SPRING_DATASOURCE_USERNAME`, and `SPRING_DATASOURCE_PASSWORD` in the backend process environment.

### Persistent database for deployment
The deployed frontend uses the backend URL configured in `frontend/js/config.js`. For a deployed backend, provision a managed MySQL database and set these environment variables in the backend hosting service (for example, the Render web service's Environment settings):

- `SPRING_DATASOURCE_URL`: `jdbc:mysql://DB_HOST:DB_PORT/DB_NAME` (include any SSL parameters required by your database provider)
- `SPRING_DATASOURCE_USERNAME`: the database username
- `SPRING_DATASOURCE_PASSWORD`: the database password

Use the database provider's host, port, and database name; keep credentials in the hosting service's environment settings, not in source files. The backend already includes the MySQL JDBC driver. Restart or redeploy the backend after setting the variables, then check its logs for a successful database connection. Keep the local H2 default for local development.

Changing the datasource does not copy data from H2 to MySQL. If the existing H2 database still contains doctor accounts or other records you need, export and migrate them before switching the deployed service. After switching, create a test doctor account, reload the admin page, and verify it remains listed.

Demo mode is enabled by default (`SECOND_SERVE_DEMO_MODE=true` and `APP_CONFIG.DEMO_MODE=true`): hospital subscriptions and doctor-seat limits are presentation concepts and do not block invitations, doctor access, appointment imports, or slot creation. Authentication, hospital ownership checks, invitation activation, and platform-admin approval remain enforced. Set both flags to `false` for deployments that need subscription and seat enforcement.

To start the local backend, run `mvn spring-boot:run` from the `backend/` directory. Serve the `frontend/` directory with VS Code Live Server and open `doctor-access.html`; the other portals remain available from the same frontend server.

For production, set a private `JWT_SECRET` of at least 32 bytes, `SECOND_SERVE_ADMIN_EMAIL` (matching `APP_CONFIG.ADMIN_EMAIL`), and `SECOND_SERVE_ADMIN_PASSWORD` in the backend process environment. Use the same admin password as the platform admin account. Never commit these values. The configured admin is provisioned at backend startup; demo backend accounts are disabled unless `SECOND_SERVE_SEED_DEMO_DATA=true`.

The configured backend admin password is authoritative at startup: changing `SECOND_SERVE_ADMIN_PASSWORD` and restarting the backend updates the provisioned admin credential. After reconnecting from the Admin Portal, the browser's local admin credential hash is synchronized to the verified password.

The browser's one-time admin setup does not create the secure backend admin. For local H2 development, set `SECOND_SERVE_ADMIN_EMAIL` and `SECOND_SERVE_ADMIN_PASSWORD` to the same admin credentials before starting the backend. In PowerShell, enter the password privately when prompted:

```powershell
$env:SECOND_SERVE_ADMIN_EMAIL = "anandhi3@gmail.com"
$securePassword = Read-Host "Enter the existing admin password" -AsSecureString
$env:SECOND_SERVE_ADMIN_PASSWORD = (New-Object System.Net.NetworkCredential("", $securePassword)).Password
mvn spring-boot:run
```

On the first hospital sign-in, an existing local hospital account is provisioned in the backend using its verified credentials. Existing browser-only doctor entries can be moved into secure invitations from Doctors & Staff. Subscription and seat restrictions apply only when demo mode is disabled. Existing appointments are imported by the hospital portal and linked to an activated doctor only when the assignment matches that doctor's backend account. Existing records assigned to an unactivated or unmatched doctor remain unassigned until the hospital reassigns them.

The admin Hospital Subscriptions page also syncs existing active or revoked plan assignments to the backend. Each hospital must sign in once first so its secure account exists; assignments that exceed the plan's doctor-seat limit are reported and must be resolved before they can sync. Appointment changes are currently synchronized when the hospital portal opens and while it is open and receives shared-state updates; customer booking actions are not yet direct writes to the secure appointment API.

### Portal data sync
Business, customer, and admin pages share the same application state. The business portal renders available browser-cached data immediately while Firestore and secure hospital data refresh in the background. Updates refresh open pages in the same browser through browser storage events and are published to Firestore for other browsers when Firebase is configured and its security rules permit access. All portal pages need to be served from the same origin for browser-local syncing; cross-device syncing requires a reachable Firestore database. Firestore snapshots that would empty a populated business, service, schedule, booking, waitlist, or offer collection are rejected, and the populated browser state is restored to Firestore. A deliberate administrator demo-data reset is still synchronized. This safeguard does not move browser-stored data into Railway MySQL.

### Secure appointment payments
The customer checkout uses Razorpay Orders and verifies captured payments on the backend. Configure Razorpay test credentials and Firebase Admin access in the backend process environment; never put the Razorpay secret in frontend code or commit service-account credentials:

```powershell
$env:RAZORPAY_KEY_ID = "rzp_test_..."
$env:RAZORPAY_KEY_SECRET = "..."
$env:FIREBASE_PROJECT_ID = "your-firebase-project-id"
$env:GOOGLE_APPLICATION_CREDENTIALS = "C:\secure\firebase-service-account.json"
```

The Firebase service account must be allowed to read and update `secondserve_state/live_db`. Start the backend at the URL configured by `frontend/js/config.js`, then sign in to the customer portal with Firebase authentication. Payment orders use appointment fees from that shared Firestore state, and a receipt is available only after Razorpay reports the payment as captured and the backend verifies it.