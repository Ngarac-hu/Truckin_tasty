# Truckin' Tasty Food Truck Web App

A web app for the Truckin' Tasty food truck in Nakuru, Kenya. Staff log in with
their name and a PIN, clock in and out, and punch in each day's sales, expenses
and waste. Recipes live in the app. Payroll is worked out from clocked shifts
at KSh 1,000 per regular day and KSh 1,500 per event day, in two-week periods
ending on payday Thursday. Each person sees their own pay, the admin sees
everyone's pay and can mark them paid with an M-Pesa transaction code, and
everyone can download their pay stub.

All records are stored in a real database, so the cashier and the cook see the
same live data on their phones. Nothing is stored only on one phone.

## How it is hosted (free)

- **Render** (free plan) runs the app itself.
- **Neon** (free plan) holds the database.
- **GitHub** (free) holds the code and connects the two.

Why two services: Render's free plan has no permanent disk, so a simple file
database would lose everything when the app restarts. Neon free Postgres keeps
the data safe permanently at no cost.

Button names on these sites can change slightly over time. If a button looks a
little different from the name written here, pick the closest match.

## What you need before you start

- An email address you can open.
- About 30 minutes.
- This folder: `food-truck-app-deploy`. It has everything the app needs.

---

## Part A: Put the code on GitHub (about 10 minutes)

1. Go to https://github.com and click **Sign up**. Use your email, pick a
   password, and follow the steps. If you already have a GitHub account, click
   **Sign in** instead.
2. After signing in, click the **+** at the top right, then **New repository**.
3. For **Repository name**, type `truckin-tasty-app`.
4. Leave it set to **Public**. (Public only means other people can see the
   code. Your business data is not in the code; it lives in the database.)
5. Click **Create repository**.
6. On the new empty repository page, click **uploading an existing file**
   (the link in the middle of the page).
7. On your computer, open the `food-truck-app-deploy` folder. Select all the
   files and folders inside it and drag them into the GitHub upload area.
   **Do not drag in a folder called `node_modules` if you see one.** That
   folder is only needed on your own computer and Render installs it again
   by itself.
8. At the bottom of the page, click the green **Commit changes** button.
9. You should now see your files listed on GitHub: `server.js`, `package.json`,
   `README.md`, a `public` folder and the rest. If you see them, Part A is done.

## Part B: Create the free database on Neon (about 5 minutes)

1. Go to https://neon.tech and click **Sign Up**. You can sign up with your
   email, or with Google or GitHub. Follow the steps until you reach the
   Neon dashboard.
2. Click **Create a project** (or **New Project**).
3. For **Project name**, type `truckin-tasty`.
4. For **Region**, pick the closest one to Kenya. Any region works; pick
   **EU West** if you are unsure.
5. Leave the database name as it is. Click **Create project**.
6. Neon shows a **Connection string**. It looks like this:
   `postgres://yourname:yourpassword@ep-xxxx.neon.tech/neondb?sslmode=require`
   Click the **copy** button next to it. Paste it somewhere safe for now,
   for example in a note on your phone. You will need it in Part C.
   **Keep this string private.** It is the key to your database.
7. You can close the Neon tab for now. Part B is done.

## Part C: Put the app live on Render (about 10 minutes)

1. Go to https://render.com and click **Get Started**. Sign up with your
   email, or with GitHub. If you sign up with GitHub, Render will ask
   permission to see your repositories. Allow it, so it can find
   `truckin-tasty-app`.
2. On the Render dashboard, click **New +** at the top, then **Web Service**.
3. If Render asks which Git provider to use, pick **GitHub**. Find the
   repository `truckin-tasty-app` in the list and click **Connect**.
4. On the setup page, check these values:
   - **Name:** `truckin-tasty-app` (you can keep this or change it).
   - **Region:** pick the closest one to Kenya, or leave the default.
   - **Branch:** `main`.
   - **Runtime:** `Node`.
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Instance Type:** **Free**.
5. Scroll down to **Environment Variables**. Click **Add Environment Variable**.
   - **Key:** type exactly `DATABASE_URL`
   - **Value:** paste the Neon connection string you copied in Part B.
   - Click **Save**.
6. Click **Create Web Service** (or **Deploy Web Service**) at the bottom.
7. Render starts building. This takes about 2 to 5 minutes. You will see log
   lines going past. Wait until the top of the page says **Live** in green.
   If the build fails, scroll through the log for a red error line, and check
   that the `DATABASE_URL` value was pasted in full with nothing missing.
8. At the top of the page you will see your live address. It looks like:
   `https://truckin-tasty-app.onrender.com`
   Click it. Your app should open. Part C is done.

**One thing to know about the free plan:** if nobody opens the app for a
while, Render puts it to sleep. The first person to open it after that waits
about 30 to 60 seconds while it wakes up, then it works normally. Your data
is not affected.

## Part D: First login, change the PIN, add your staff (about 5 minutes)

1. Open your live address from Part C on your phone or computer.
2. You will see the login screen. Tap **Owner**, type the PIN **1234**, and tap
   **Log in**.
3. **Change the PIN right away.** Tap **More** at the bottom, then under
   **Your account** find **Change your PIN**. Type the current PIN (1234),
   then your new PIN, then tap **Change PIN**. Use a PIN only you know.
   Write it down somewhere safe.
4. **Add your cashier.** Still in **More**, under **Staff**, tap **Add staff**.
   Fill in the name, pick **Cashier**, set their PIN, and set the daily rate
   to **1000** and the event rate to **1500**. Tap **Add staff member**.
   Tell the cashier their PIN in person.
5. **Add your cook** the same way, picking **Cook** and the same rates.
6. Your staff can now open the same live address on their own phones, pick
   their name, type their PIN, and clock in.

## How your staff use it day to day

- Open the live address and log in with name and PIN.
- **Clock:** pick Regular day or Event day, tap **Clock in**. Tap **Clock out**
  at the end of the shift.
- **Day Log:** pick the date, tap the plus and minus buttons for each item
  sold, type the counted takings and the M-Pesa deposit, then **Save sales**.
  Add expenses (with the M-Pesa transaction code) and waste below.
- **Recipes:** tap a recipe to see ingredients and method.
- **Payroll:** see your own pay for the current two-week period. Tap
  **Download pay stub** to save your pay stub.
- **More:** change your own PIN, switch light or dark mode, log out.

## What the admin can do that staff cannot

- In **Payroll**, see everyone's pay, mark someone paid (with amount and
  M-Pesa code), and open **Staff hours** to add, edit or delete hours for
  anyone on any date, including past dates. Pay recalculates right away.
- In **More**, under **Staff**, change pay rates, reset a staff PIN, or
  deactivate someone. Under **Menu**, change prices, hide items, or add
  new items.

## Updating the app later

If the code changes, upload the new files to the same GitHub repository
(the same way as Part A, step 6 onwards). Render will notice the change and
redeploy by itself in a few minutes. Your data is not touched.

## Running it on your own computer (optional)

Only needed if you want to test it at home before deploying.

1. Install Node.js 18 or newer from https://nodejs.org, and install
   PostgreSQL.
2. Create a database called `foodtruck` in Postgres.
3. In this folder, copy `.env.example` to `.env` and set `DATABASE_URL` to
   your local database, for example
   `DATABASE_URL=postgres://youruser:yourpassword@localhost:5432/foodtruck`
4. Run `npm install`, then `npm start`.
5. Open http://localhost:3000 in your browser.

## If something goes wrong

- **The page never loads, or says "Application failed to respond":** in
  Render, open your web service, click **Logs**, and look for the last red
  lines. The most common cause is a wrong or incomplete `DATABASE_URL`.
  Re-copy it from Neon and update it under **Environment** in Render, then
  click **Manual Deploy** and **Deploy latest commit**.
- **"Wrong PIN" on first login:** make sure you tapped **Owner** and typed
  **1234**. If you already changed the PIN, use the new one.
- **Staff cannot log in:** check in **More, Staff** that the person is
  **Active** and that you gave them the right PIN. Use **Set PIN** to reset it.
- **The first page load is slow:** that is the free plan waking up. Wait up
  to a minute and refresh.

## What is inside this folder

- `server.js`: the whole back end (login, clock in/out, day log, recipes,
  payroll, pay stubs) and the database setup.
- `public/index.html`, `public/app.js`, `public/styles.css`: the front end
  your staff see (green and amber design, Nunito type, pill buttons).
- `package.json`: the list of parts the app needs (`express`, `pg`,
  `bcryptjs`) and the start command.
- `render.yaml`: the Render settings, so the service can also be created
  from this file with Render Blueprints.
- `.env.example`: a sample of the settings the app needs. Never put your
  real database password in a file that goes to GitHub.
