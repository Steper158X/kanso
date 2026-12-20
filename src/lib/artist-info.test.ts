import { beforeEach, expect, test } from "nsh/test";
import { clearArtistInfoCache, loadArtistInfo, parseBiography } from "./artist-info";

beforeEach(() => clearArtistInfoCache());

test("a Last.fm biography becomes plain text with its Read more link kept apart", () => {
  const bio =
    'Radiohead are an English rock band from <b>Abingdon</b>, Oxfordshire.<br/>Formed in 1985 &amp; still going. <a target=\'_blank\' href="https://www.last.fm/music/Radiohead" rel="nofollow">Read more on Last.fm</a>';
  expect(parseBiography(bio)).toEqual({
    text: "Radiohead are an English rock band from Abingdon, Oxfordshire.\nFormed in 1985 & still going.",
    link: { label: "Read more on Last.fm", url: "https://www.last.fm/music/Radiohead" },
  });
});

test("scripts, styles, event handlers and comments never reach the text", () => {
  const bio =
    '<p onclick="steal()">Hello</p><script>alert("x")</script><style>p{color:red}</style><!-- hidden --><img src=x onerror=alert(1)><iframe src="https://evil.test">frame</iframe>World';
  expect(parseBiography(bio)).toEqual({ text: "Hello\n\nWorld" });
});

test("escaped markup and entities decode to text, not tags", () => {
  expect(parseBiography("Rock &lt;b&gt;and&lt;/b&gt; roll &#38; more &#x263A; caf&eacute;")?.text).toBe(
    "Rock and roll & more ☺ caf&eacute;",
  );
  expect(parseBiography("Rock <3 forever, a < b")?.text).toBe("Rock <3 forever, a < b");
  expect(parseBiography("Cut off at the end <a href=")?.text).toBe("Cut off at the end");
});

test("only an http(s) trailing link is kept", () => {
  expect(parseBiography('Bio. <a href="javascript:alert(1)">Read more</a>')).toEqual({ text: "Bio." });
  expect(parseBiography("Bio. <a href='http://example.test/a?b=1&amp;c=2'>More</a>.")).toEqual({
    text: "Bio.",
    link: { label: "More", url: "http://example.test/a?b=1&c=2" },
  });
});

test("of several links only the last, trailing one is the link; the others stay as text", () => {
  expect(
    parseBiography('Played with <a href="https://a.test">Blur</a> and Oasis. <a href="https://b.test/x">Read more</a>'),
  ).toEqual({ text: "Played with Blur and Oasis.", link: { label: "Read more", url: "https://b.test/x" } });
  expect(parseBiography('Played with <a href="https://a.test">Blur</a> once.')).toEqual({ text: "Played with Blur once." });
});

test("an empty biography, or one that is only a link, gives nothing", () => {
  expect(parseBiography(undefined)).toBe(null);
  expect(parseBiography("")).toBe(null);
  expect(parseBiography("  <br/> ")).toBe(null);
  expect(parseBiography('<a href="https://www.last.fm/music/X">Read more on Last.fm</a>')).toBe(null);
});

/** A client whose getArtistInfo2 answers from `reply` and counts its calls. */
function fakeClient(reply: () => Promise<{ biography: string; similarArtists: { id: string; name: string }[] }>, baseUrl = "https://music.test") {
  const calls: string[] = [];
  return {
    calls,
    client: {
      baseUrl,
      getArtistInfo2: async (id: string) => {
        calls.push(id);
        return reply();
      },
    },
  };
}

test("artist info is cached per server and artist", async () => {
  const fake = fakeClient(async () => ({
    biography: "A band.",
    similarArtists: [
      { id: "ar2", name: "Friends" },
      { id: "", name: "Not in library" },
      { id: "ar1", name: "Itself" },
    ],
  }));
  const first = await loadArtistInfo(fake.client, "ar1");
  expect(first).toEqual({ biography: { text: "A band." }, similarArtists: [{ id: "ar2", name: "Friends" }] });
  expect(await loadArtistInfo(fake.client, "ar1")).toBe(first);
  expect(fake.calls).toEqual(["ar1"]);

  await loadArtistInfo(fake.client, "ar2");
  await loadArtistInfo({ ...fake.client, baseUrl: "https://other.test" }, "ar1");
  expect(fake.calls).toEqual(["ar1", "ar2", "ar1"]);
});

test("a failed lookup shows nothing and is tried again next time", async () => {
  let fail = true;
  const fake = fakeClient(async () => {
    if (fail) throw new Error("offline");
    return { biography: "Back.", similarArtists: [] };
  });
  expect(await loadArtistInfo(fake.client, "ar1")).toEqual({ biography: null, similarArtists: [] });
  fail = false;
  expect(await loadArtistInfo(fake.client, "ar1")).toEqual({ biography: { text: "Back." }, similarArtists: [] });
  expect(fake.calls.length).toBe(2);
});
