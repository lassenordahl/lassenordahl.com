// Well-known public history, for the "Out in the world" lines. Nothing here is about the family.
// Last is the page on Norwegian Wikipedia, where there is one.
const W = "https://en.wikipedia.org/wiki/", NO = "https://no.wikipedia.org/wiki/";
export const HISTORY = [
  [1807, "no", "War with Britain closes the sea to Norway, and grain runs short", "Gunboat_War", "Kanonbåtkrigen"],
  [1814, "no", "Norway writes its own constitution on 17 May, then enters a union with Sweden", "Constitution_of_Norway", "Norges_Grunnlov"],
  [1825, "no", "The sloop Restauration sails, the first organised group of Norwegian emigrants to America", "Restauration_(ship)", "«Restauration»"],
  [1854, "no", "Norway's first railway opens, from Christiania (Oslo) to Eidsvoll", "Trunk_Line", "Hovedbanen"],
  [1905, "no", "Norway leaves the union with Sweden and is independent", "Dissolution_of_the_union_between_Norway_and_Sweden", "Unionsoppløsningen"],
  [1911, "no", "Roald Amundsen reaches the South Pole", "Amundsen%27s_South_Pole_expedition", "Framekspedisjonen"],
  [1913, "no", "All Norwegian women get the vote", "Women%27s_suffrage", "Kvinnelig_stemmerett"],
  [1940, "no", "Germany invades Norway on 9 April", "German_invasion_of_Norway", "Norge_under_andre_verdenskrig"],
  [1945, "no", "Norway is free again on 8 May", "German_occupation_of_Norway", "Norge_under_andre_verdenskrig"],
  [1952, "no", "Oslo hosts the Winter Olympics", "1952_Winter_Olympics", "Vinter-OL_1952"],
  [1969, "no", "Oil is found at Ekofisk in the North Sea", "Ekofisk_oil_field", "Ekofiskfeltet"],
  [1994, "no", "Lillehammer hosts the Winter Olympics", "1994_Winter_Olympics", "Vinter-OL_1994"],
  [1849, "dk", "Denmark gets its first democratic constitution", "Constitution_of_Denmark", "Danmarks_grunnlov"],
  [1864, "dk", "Denmark loses a war with Prussia and Austria, and much of its land", "Second_Schleswig_War", "Andre_slesvigske_krig"],
  [1809, "se", "Sweden loses Finland to Russia", "Finnish_War", "Finskekrigen"],
  [1867, "se", "Crops fail in Sweden. Hunger follows, and many leave for America", "Swedish_famine_of_1867%E2%80%931869"],
  [1795, "pl", "Poland is divided between its neighbours and disappears from the map for 123 years", "Partitions_of_Poland", "Polen-Litauens_tre_delinger"],
  [1863, "pl", "Poles rise up against Russian rule", "January_Uprising", "Januaroppstanden"],
  [1918, "pl", "Poland is an independent country again", "Second_Polish_Republic", "Andre_polske_republikk"],
  [1939, "pl", "Germany and then the Soviet Union invade Poland", "Invasion_of_Poland", "Invasjonen_av_Polen"],
  [1944, "pl", "The Warsaw Uprising: 63 days of fighting", "Warsaw_Uprising", "Warszawaoppstanden"],
  [1978, "pl", "Karol Wojtyła of Kraków becomes Pope John Paul II", "Pope_John_Paul_II", "Johannes_Paul_II"],
  [1980, "pl", "The trade union Solidarity is founded in Gdańsk", "Solidarity_(Polish_trade_union)", "Solidaritet_(fagforbund)"],
  [1989, "pl", "Partly free elections end communist rule in Poland", "1989_Polish_parliamentary_election"],
  [1861, "us", "The American Civil War begins", "American_Civil_War", "Den_amerikanske_borgerkrigen"],
  [1871, "us", "The Great Chicago Fire", "Great_Chicago_Fire", "Brannen_i_Chicago_1871"],
  [1789, "", "The French Revolution begins", "French_Revolution", "Den_franske_revolusjon"],
  [1876, "", "Alexander Graham Bell patents the telephone", "Invention_of_the_telephone"],
  [1903, "", "The Wright brothers fly the first aeroplane", "Wright_Flyer", "Wright_Flyer"],
  [1914, "", "The First World War begins", "World_War_I", "Første_verdenskrig"],
  [1918, "", "The Spanish flu spreads around the world", "Spanish_flu", "Spanskesyken"],
  [1969, "", "People walk on the Moon for the first time", "Apollo_11", "Apollo_11"],
  [1989, "", "The Berlin Wall falls", "Fall_of_the_Berlin_Wall"],
].map(([year, land, text, page, norsk]) => ({ year, land, text, url: W + page, norsk: norsk && NO + encodeURIComponent(norsk) })).sort((a, b) => a.year - b.year);

// Which country a point is in, near enough for choosing history. Not for drawing borders.
export function landOf(p) {
  if (p?.lat == null) return null;
  const { lat, lon } = p;
  if (lon < -60 && lat > 24 && lat < 50) return "us";
  if (lat > 49 && lat < 54.9 && lon > 14.1 && lon < 24.2) return "pl";
  if (lat > 54.5 && lat < 57.8 && lon > 8 && lon < 12.7) return "dk";
  const border = lat < 59.2 ? 11.3 : lat < 61.5 ? 12.5 : lat < 64.5 ? 13 : lat < 66.5 ? 15 : 18;
  if (lat > 55.3 && lat < 69 && lon >= border && lon < 24) return "se";
  if (lat >= 57.8 && lat < 71.5 && lon > 4 && lon < 31) return "no";
  return null;
}
