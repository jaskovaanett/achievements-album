# Achievements album

One shared page for everything you are proud of from 2026. Write it down, add a polaroid photo, a date and a comment, and place it anywhere on the page. Friends join with an invitation code. When the album is finished, you can download everyone's page or only your own as a PDF or an image.

It is a plain static site (HTML, CSS, JavaScript) with no build step and no external requests except to your own database.

## Try it

Open `index.html` in a browser. Until a database is connected, albums are saved only in that browser.

## Put it online with GitHub Pages

1. Upload the contents of this folder to a repository.
2. In the repository open **Settings > Pages**, choose **Deploy from a branch**, then the `main` branch and the `/ (root)` folder.

## Turn on writing together

GitHub Pages cannot store data, so shared albums need a free [Supabase](https://supabase.com) project.

1. In Supabase open **SQL Editor**, paste all of `supabase/schema.sql` and run it once.
2. Copy the project URL and the **publishable** key into `js/config.js`. That key is meant to be public. Never put the secret key there.

A free Supabase project is paused after a period with no activity and has to be resumed in the dashboard.

## See how many people use it

Once the database is connected, open **SQL Editor** in Supabase and run:

```sql
select * from album_private.usage;
```

It shows the number of albums, people, achievements and finished albums for each month. These are only totals, and only the owner of the Supabase project can see them. A person who joins two albums is counted twice. Without a database nothing is counted.

## Privacy

The invitation code is the only key to an album. Anyone who has it can see and change everything in it, so share it only with people you trust. The tables cannot be read from the web directly; every request has to include a valid code.

## Pictures

The green background and the four sample photos were generated for this project, so they can be published with it.

## Fonts

Instrument Serif and Instrument Sans, both under the [SIL Open Font License 1.1](https://openfontlicense.org).
