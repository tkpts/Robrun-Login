# ROB RUN Assistant

## Run locally

```powershell
node server.js
```

Open `http://127.0.0.1:3000/login.html`.

## Deploy publicly

This project includes a `Dockerfile` and is ready for any Docker-compatible hosting service. Set these environment variables on the host:

```text
NODE_ENV=production
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_SECRET_KEY=sb_secret_xxx
AUTH_SECRET=a-long-random-secret
```

Serve the site through an HTTPS domain; production session cookies are marked `Secure` automatically. Never put `SUPABASE_SECRET_KEY` in GitHub or browser JavaScript.

```powershell
docker build -t robrun .
docker run -d --name robrun -p 3000:3000 --env-file .env robrun
```

The first registered account becomes admin. Use `/admin.html` to manage roles, passwords, temporary suspension, and bans.

For a no-cost public deployment on Render and Supabase, follow [DEPLOY_FREE.md](DEPLOY_FREE.md).

## Deploy on Render

1. Push this project to a GitHub repository.
2. In Render, choose **New** → **Blueprint** and connect that repository.
3. Create a free Supabase project, open its SQL Editor, and run [supabase/schema.sql](supabase/schema.sql).
4. In Supabase Connect, copy the Project URL and **secret** API key.
5. Render detects `render.yaml`, creates a Free web service, and prompts for those two values. `AUTH_SECRET` is generated automatically.
6. After deployment, open the generated `onrender.com` URL and register the first admin account.
