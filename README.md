# InsureFlow: Insurance Policy and Claims Management Platform

Full stack app: React (Vite) + Node.js/Express REST API + MySQL, with JWT auth,
role-based access (customer / claims adjuster) and optional Gemini AI claim summaries.

## Setup
1. **Database:** `mysql -u root -p < backend/schema.sql`
2. **Backend:**
   ```
   cd backend
   cp .env.example .env     # fill DB_PASSWORD, JWT_SECRET, optional GEMINI_API_KEY
   npm install
   npm start                # http://localhost:5000
   ```
3. **Frontend:**
   ```
   cd frontend
   npm install
   npm run dev              # http://localhost:5173
   ```
4. Register one **customer** and one **adjuster** account to try both roles.

## REST API
| Method | Endpoint | Who | Purpose |
|---|---|---|---|
| POST | /api/auth/register, /api/auth/login | all | Create account, get JWT |
| GET/POST | /api/policies | customer (own) / adjuster (all) | List or create policies |
| POST | /api/claims | customer | File claim (validated against active policy and coverage) |
| GET | /api/claims | customer (own) / adjuster (all) | List claims |
| PATCH | /api/claims/:id/status | adjuster | under_review / approved / rejected |
| POST | /api/claims/:id/summary | adjuster | Gemini AI summary and red flags |

## Git
```
git init
git add .
git commit -m "Initial commit: InsureFlow full stack app"
```
Then create a GitHub repo and push, and add the link to your resume.
