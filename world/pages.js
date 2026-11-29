/*
 * Dialog pages for every place on the island, built from window.PORTFOLIO_CONTENT.
 * Page = { title, blocks: Block[], links: { label, url }[] }
 * Block = { type: "h" | "p" | "li" | "meta", text }
 */

const content = window.PORTFOLIO_CONTENT;
const { profile, now, about, skills, contact } = content;
const [school] = content.education;
const [basketball, violin] = about.interests;

const ASCII_SWAPS = { "\u2014": "-", "\u2013": "-", "\u00b7": "/" };

function ascii(text) {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x00-\x7f]/g, (ch) => ASCII_SWAPS[ch] ?? "?");
}

const h = (text) => ({ type: "h", text: ascii(text) });
const p = (text) => ({ type: "p", text: ascii(text) });
const li = (text) => ({ type: "li", text: ascii(text) });
const meta = (text) => ({ type: "meta", text: ascii(text) });
const link = (label, url) => ({ label: ascii(label), url });
const play = (label, game) => ({ label, game });

const resumeLink = link("Resume (PDF)", profile.resumeUrl);

function jobPage(company) {
  const job = content.experience.find((entry) => entry.company === company);
  return {
    title: job.company,
    blocks: [
      meta(`${job.title} | ${job.location} | ${job.dates}`),
      p(job.summary),
      h("What I did"),
      ...job.bullets.map(li),
      h("Stack"),
      p(job.tech.join(" / "))
    ],
    links: job.companyUrl ? [link(job.companyUrl.replace(/^https?:\/\//, "").replace(/\/$/, ""), job.companyUrl)] : []
  };
}

function projectPage(project) {
  return {
    title: project.title,
    blocks: [
      meta(`${project.status} | ${project.badge}`),
      p(project.summary),
      p(project.description),
      h("Highlights"),
      ...project.bullets.map(li),
      h("Stack"),
      p(project.tech.join(" / "))
    ],
    links: [link(project.linkLabel, project.link)]
  };
}

function storyPage() {
  const chapters = [
    { dates: school.dates, text: `${school.degree} at ${school.school}, ${school.location}.` },
    ...[...content.experience].reverse().map((job) => ({
      dates: job.dates,
      text: `${job.title} at ${job.company}, ${job.location}.`
    }))
  ];
  return {
    title: "My Story",
    blocks: [
      p("Memory Lane is the street just north of here. Each building on it is a chapter, oldest on the west end. Walk left from this monument to start at Brandeis."),
      ...chapters.flatMap((chapter) => [h(chapter.dates), p(chapter.text)]),
      h("Today"),
      p(profile.subtitle),
      p(profile.tagline)
    ],
    links: [resumeLink]
  };
}

export const PAGES = {
  welcome: [
    {
      title: profile.name,
      blocks: [
        meta(profile.subtitle),
        p(profile.tagline),
        meta(profile.location),
        h("How to play"),
        li("Walk with the arrow keys or WASD."),
        li("Stand by a door or sign and press E, Enter, or Space to read it."),
        li("Press M for the island map and fast travel."),
        li("Esc closes a window. Click a link or press its number to open it."),
        h("Where to start"),
        li("Memory Lane, the street north of this plaza, tells my story from Brandeis to Theron."),
        li("The Project Workshop to the east has everything I have built."),
        li("The Post Office in the southeast has every way to reach me."),
        li("Shoot hoops at The Court, or play the violin on The Stage.")
      ],
      links: [resumeLink, link("Terminal version", "index.html"), link("Simple HTML version", "simple.html")]
    }
  ],
  story: [storyPage()],
  brandeis: [
    {
      title: school.school,
      blocks: [
        meta(`${school.location} | ${school.dates}`),
        p(school.degree),
        meta(school.honors),
        h("Highlights"),
        ...school.bullets.map(li)
      ],
      links: []
    }
  ],
  genpulse: [jobPage("GenPulse")],
  gain: [jobPage("GAIN")],
  kairo: [jobPage("Kairo")],
  theron: [jobPage("Theron")],
  now: [
    {
      title: "Right Now",
      blocks: [p(now.intro), h("Current focus"), ...now.focus.map(li)],
      links: []
    },
    ...now.cards.map((card) => ({
      title: card.eyebrow,
      blocks: [h(card.title), p(card.body), ...card.list.map(li)],
      links: [link(card.link.label, card.link.url)]
    }))
  ],
  workshop: content.projects.map(projectPage),
  skills: [
    {
      title: "Skills",
      blocks: skills.flatMap((group) => [h(group.title), p(group.items.join(" / "))]),
      links: []
    }
  ],
  home: [
    {
      title: "About Me",
      blocks: [p(about.intro), ...about.cards.flatMap((card) => [h(card.title), p(card.body)])],
      links: []
    },
    {
      title: "Values",
      blocks: about.values.flatMap((value) => [h(value.title), p(value.body)]),
      links: []
    },
    {
      title: "Interests",
      blocks: about.interests.map(li),
      links: []
    }
  ],
  court: [
    {
      title: "The Court",
      blocks: [p(basketball), p("Step up to the free throw line and release when the marker hits the sweet spot.")],
      links: [play("Shoot some hoops", "hoops")]
    }
  ],
  stage: [
    {
      title: "The Stage",
      blocks: [p(violin), p("Pick up the violin and play a D major scale with your keyboard or by tapping the strings.")],
      links: [play("Play the violin", "violin")]
    }
  ],
  post: [
    {
      title: "Contact",
      blocks: [p(contact.intro), ...contact.methods.map((method) => li(`${method.label}: ${method.value}`))],
      links: [...contact.methods.map((method) => link(method.label, method.href)), resumeLink]
    }
  ]
};
