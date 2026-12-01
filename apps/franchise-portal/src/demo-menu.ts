/**
 * Mr. Cow's menu for the demo register, with the prices on the website menu
 * (mrcowcorndog.com/menu) as of 2026-12-01. Only used while the demo register
 * stands in for Clover; Clover will send the real line items.
 */
export interface MenuItem { ref: string; name: string; category: "corn_dog" | "side" | "drink"; priceMinor: number }

export const demoMenu: { label: string; items: MenuItem[] }[] = [
  {
    label: "Corn dogs",
    items: [
      { ref: "classic", name: "Classic", category: "corn_dog", priceMinor: 550 },
      { ref: "fried-potato", name: "Fried Potato", category: "corn_dog", priceMinor: 650 },
      { ref: "flaming-cheetah", name: "Flaming Cheetah", category: "corn_dog", priceMinor: 650 },
      { ref: "flaming-potato", name: "Flaming Potato", category: "corn_dog", priceMinor: 750 },
      { ref: "yamyam-churro", name: "YamYam Churro", category: "corn_dog", priceMinor: 650 },
      { ref: "fruity-pop", name: "Fruity Pop", category: "corn_dog", priceMinor: 600 },
      { ref: "spaghetti-stix", name: "Spaghetti Stix", category: "corn_dog", priceMinor: 650 },
      { ref: "messy-kinako", name: "Messy Kinako", category: "corn_dog", priceMinor: 650 },
      { ref: "slaw-dog", name: "Mr. Cow Slaw Dog", category: "corn_dog", priceMinor: 700 },
      { ref: "cheesy-cheeto-dog", name: "Cheesy Cheeto Dog", category: "corn_dog", priceMinor: 750 },
    ],
  },
  {
    label: "Sides",
    items: [
      { ref: "fries", name: "Fries", category: "side", priceMinor: 500 },
      { ref: "garlic-parmesan-fries", name: "Garlic Parmesan Fries", category: "side", priceMinor: 500 },
      { ref: "snow-sweet-potato-fries", name: "Snow Sweet Potato Fries", category: "side", priceMinor: 500 },
      { ref: "cajun-ranch-fries", name: "Cajun Ranch Fries", category: "side", priceMinor: 500 },
      { ref: "flaming-cheesy-cheeto-fries", name: "Flaming Cheesy Cheeto Fries", category: "side", priceMinor: 500 },
    ],
  },
  {
    label: "Milk tea",
    items: [
      { ref: "milk-tea-regular", name: "Milk Tea (regular)", category: "drink", priceMinor: 550 },
      { ref: "milk-tea-large", name: "Milk Tea (large)", category: "drink", priceMinor: 650 },
    ],
  },
];
