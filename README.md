# SKYHUNT with Aviationstack

This package replaces the previous flight feeds with Aviationstack. The existing pages, collection, Flight ID, news, Spin, AI Finder and Sky Lens remain included. Global Radar and Nearby now use Leaflet maps with Aviationstack positions.

## Deploy from GitHub with Vercel

1. Upload the contents of this ZIP to the root of your GitHub repository, including the **api** folder. Replace the old website files and remove obsolete files from the previous deployment if they remain in the repository.
2. In Vercel, choose **Add New → Project** and import that repository. Choose the repository root as the root directory and keep the default settings. No build command is required.
3. In the project’s **Settings → Environment Variables**, add AVIATIONSTACK_API_KEY with your Aviationstack key as its value. Select Production and any preview environments you use.
4. Deploy. If you added the variable after deploying, redeploy the latest deployment.
5. Open the Vercel site URL and try Global Radar or Spin. The endpoint at /api/flights should return JSON with ok: true when the provider responds successfully.

GitHub Pages alone cannot run the included API function. Use the Vercel site URL for the full working site. Keep the key in the deployment environment variable and avoid adding it to website files.

## Coverage and usage

Aviationstack’s flights endpoint has no documented radius filter. The API function fetches up to three pages of active flights (100 records per page) and the browser filters positions for Nearby and Sky Lens. This is a bounded sample, so a location can show no flights even when aircraft are present. Only records with a live position appear. Aircraft follow refreshes against this sample every two minutes and may stop when a flight leaves the sample. The maps use OpenStreetMap tiles.

The function and browser cache snapshots for two minutes where available. Serverless instances can restart and separate requests can consume additional API calls. Each page requested from Aviationstack counts toward your allowance. The free plan has a small monthly allowance. Check your plan’s limits and licensing before public use. Increase the page count in api/flights.js only if your allowance supports the additional calls.

Camera and location features require browser permission and a secure site connection. Flight data may be delayed or incomplete. This site is for entertainment and is not suitable for navigation.

## Files

The website is in the repository root. api/flights.js is the Vercel function. package.json and vercel.json configure the deployment.
