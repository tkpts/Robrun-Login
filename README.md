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
DATA_DIR=/data
```

Attach a persistent volume at `/data`. It stores the user database and must persist across redeploys. Serve the site through an HTTPS domain; production session cookies are marked `Secure` automatically.

```powershell
docker build -t robrun .
docker run -d --name robrun -p 3000:3000 -v robrun-data:/data -e NODE_ENV=production robrun
```

The first registered account becomes admin. Use `/admin.html` to manage roles, passwords, temporary suspension, and bans.

## Deploy on Render

1. Push this project to a GitHub repository.
2. In Render, choose **New** → **Blueprint** and connect that repository.
3. Render detects `render.yaml`. Create the service on the `starter` plan because persistent disks are required to retain user accounts.
4. After deployment, open the generated `onrender.com` URL and register the first admin account.
