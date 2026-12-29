// Three invented documents, each with what a model might have extracted from it.
export const samples = [
  {
    name: "Board minutes",
    title: "Transit board minutes",
    source: `PORT ELLERY TRANSIT BOARD
Minutes of the regular meeting, March 12, 2026

Chair Dana Whitfield called the meeting to order at 6:05 pm with seven of nine members present.

Budget. After a short debate, the board approved an operating budget of $2.4 million for the harbor ferry, to run from July 1, 2026. The vote was six to one.

Night bus. Members heard a proposal for an hourly night bus. The board did not approve the night bus, and asked staff to return with a cheaper plan in the fall.

Fares. Single fares stay at $3.25. The day pass rises to $8, the first increase in four years.

Safety. Staff reported 14 minor incidents over the winter, down from 21 the winter before. No one was seriously hurt.

The meeting closed at 7:40 pm. The next meeting is on April 9, 2026.`,
    claims: [
      {
        claim: "The ferry budget is $2.5 million.",
        quote: "the board approved an operating budget of $2.5 million for the harbor ferry",
        values: [{ type: "number", value: 2500000 }],
      },
      {
        claim: "The new budget starts on July 1, 2026.",
        quote: "for the harbor ferry, to run from July 1, 2026",
        values: [{ type: "date", value: "2026-07-01" }],
      },
      {
        claim: "The night bus was approved.",
        quote: "The board did approve the night bus",
      },
      {
        claim: "The day pass rises to $8 on July 1.",
        quote: "The day pass rises to $8, the first increase in four years",
        values: [
          { type: "number", value: 8 },
          { type: "date", value: "2026-07-01" },
        ],
      },
      {
        claim: "Winter incidents fell from 21 to 14.",
        quote: "Staff reported 14 minor incidents ... down from 21 the winter before",
        values: [
          { type: "number", value: 14 },
          { type: "number", value: 21 },
        ],
      },
      {
        claim: "Riders praised the new ferry schedule.",
        quote: "Several riders spoke in favor of the new timetable",
      },
    ],
  },
  {
    name: "Recall notice",
    title: "Kettle recall notice",
    source: `RECALL NOTICE: TAMBERLIN K2 KETTLE

Tamberlin is recalling about 41,000 K2 electric kettles sold between January 15 and June 30, 2026.

Why. The lid may crack when the kettle is heated above 95 \u00b0C, and hot water may spill. We know of eleven reports of cracked lids. Two people had minor burns.

What to do. Stop using the kettle. You do not need to return it. Write to us for a free replacement lid, which arrives within ten days. If you would rather have your money back, we will refund the full price of $38.50.

Which kettles. The model number is on the base. Only kettles marked K2 are affected. The K2 Mini has a different lid and is safe to use.`,
    claims: [
      {
        claim: "About 41,000 kettles are being recalled.",
        quote: "Tamberlin is recalling about 41,000 K2 electric kettles",
        values: [{ type: "number", value: 41000 }],
      },
      {
        claim: "There were 11 reports and no injuries.",
        quote: "We know of eleven reports of cracked lids. No one was hurt.",
        values: [{ type: "number", value: 11 }],
      },
      {
        claim: "Owners must send the kettle back.",
        quote: "You do need to return it",
      },
      {
        claim: "The refund is $38.50 and is paid within ten days.",
        quote: "we will refund the full price of $38.50",
        values: [
          { type: "number", value: 38.5 },
          { type: "text", value: "ten days" },
        ],
      },
      {
        claim: "The K2 Mini is not affected.",
        quote: "The K2 Mini has a different lid and is safe to use",
        values: [{ type: "text", value: "K2 Mini" }],
      },
      { claim: "The kettles were made in a single factory." },
    ],
  },
  {
    name: "Research note",
    title: "Rooftop basil note",
    source: `FIELD NOTE 7
Shade cloth and basil on a hot roof

We grew 120 basil plants on a flat roof for twelve weeks, from May 4 to July 27, 2025. Half of the plants stood under shade cloth that blocks 30% of the light. The other half stood in full sun.

Shaded plants gave a mean harvest of 212 g per plant. Plants in full sun gave 148 g. The gap was widest in the three hottest weeks, when the roof passed 40 \u00b0C on most afternoons.

Shaded plants flowered nine days later on average. We did not measure flavor, and we tested only one variety.

These results come from one roof and one summer. They suggest that light shade helps basil in extreme heat. They do not show that it helps in milder weather.`,
    claims: [
      {
        claim: "The trial used 120 plants over 12 weeks.",
        quote: "We grew 120 basil plants on a flat roof for twelve weeks",
        values: [
          { type: "number", value: 120 },
          { type: "number", value: 12 },
        ],
      },
      {
        claim: "Shaded plants gave 221 g each.",
        quote: "Shaded plants gave a mean harvest of 221 g per plant",
        values: [{ type: "number", value: 221 }],
      },
      {
        claim: "Shade raised the harvest by 43%.",
        quote: "Shaded plants gave a mean harvest of 212 g per plant. Plants in full sun gave 148 g",
        values: [{ type: "number", value: 43 }],
      },
      {
        claim: "Shaded basil tasted better.",
        quote: "Tasters preferred the leaves grown in shade",
      },
      {
        claim: "Shade also helps in milder weather.",
        quote: "They do show that it helps in milder weather",
      },
    ],
  },
];

// What "Use your own" starts with, so the form explains itself.
export const starter = {
  source:
    "The library will close at 5 pm on Fridays from October 2, 2026. Weekend hours do not change. The reading room holds 48 seats.",
  claims: [
    {
      claim: "The library closes at 5 pm on Fridays.",
      quote: "The library will close at 5 pm on Fridays",
      number: "5",
      date: "",
    },
    {
      claim: "The reading room has 84 seats.",
      quote: "The reading room holds 84 seats",
      number: "84",
      date: "",
    },
  ],
};
