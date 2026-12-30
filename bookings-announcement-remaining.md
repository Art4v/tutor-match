# Lesson bookings announcement: who is left to send

Snapshot taken 30 December 2026, after the first send was stopped partway.
Production. Names and profile links only, no email addresses.

## Where it stands

- Sent on 30 December: 162 tutors have the in-app notification (about 154 of them
  also got the email, 8 are in-app only because their email was never confirmed).
- Left to send: **122 tutors** (121 get the notification and the email,
  1 in-app only). They are listed below.
- 99 of the 122 were reached on 30 December but their email was rejected
  (Resend daily quota). Their in-app notification was deleted so the next run
  sends them both together. The other 23 were never reached.

## To send the rest

Resend's daily quota is a rolling 24 hours, so wait until after about 3:15 pm
Sydney time on 31 December (or upgrade the Resend plan). On the free plan the
cap is believed to be 100 emails a day, so 121 emails may not fit in one day:
check the quota in the Resend dashboard first.

Run it against production (the Supabase and Resend values come from `.env.prod`):

```
node scripts/notify-lesson-bookings.mjs            # dry run, should list these 122
node scripts/notify-lesson-bookings.mjs --apply    # sends
```

The script works out who is left by itself (anyone without a `bookings_intro`
notification), so this list is a record, not an input. If the quota runs out
again mid-run, the tutors after that point get the notification without the email.

## Notification and email (121)

- Braveen Mohanathas (`/tutor/braveen-mohanathas`)
- Henry Smith (`/tutor/henry-smith`)
- Maple Truong (`/tutor/maple-truong`)
- Aditya Bhatia (`/tutor/aditya-bhatia`)
- Nikhil Shankar (`/tutor/nikhil-shankar`)
- Finnian Colwell (`/tutor/finnian-colwell`)
- Ethan Subedi (`/tutor/ethan-subedi`)
- James Liu (`/tutor/james-liu-2`)
- Elliott Cao (`/tutor/elliott-cao`)
- Crystal Phuong (`/tutor/crystal-phuong`)
- James Cui (`/tutor/james-cui`)
- Ozan Hassan (`/tutor/ozan-hassan`)
- Helena Han (`/tutor/helena-han`)
- Christina Kong (`/tutor/christina-kong`)
- Oscar Burrows (`/tutor/oscar-burrows`)
- Ashley Kim (`/tutor/ashley-kim`)
- Jeanette Iacovitti (`/tutor/jeanette-iacovitti`)
- Yash Ghule (`/tutor/yash-ghule`)
- Isabella Wong (`/tutor/isabella-wong`)
- Kanishka Bhasin (`/tutor/kanishka-bhasin`)
- Nicole Vassileff (`/tutor/nicole-vassileff`)
- Charlize Miranda (`/tutor/charlize-miranda`)
- Daniel (Ho Fai) Yu (`/tutor/daniel-ho-fai-yu`)
- Acelin Fan (`/tutor/acelin-fan`)
- Gabriel Garcia (`/tutor/gabriel-garcia`)
- Leon Shen (`/tutor/leon-shen`)
- Rahul Tumuluri (`/tutor/rahul-tumuluri`)
- Stanley Wu (`/tutor/stanley-wu`)
- Sai Prakhya (`/tutor/sai-prakhya`)
- Christopher Lau (`/tutor/christopher-lau`)
- Vasili Filippatos (`/tutor/vasili-filippatos`)
- Cloris (`/tutor/cloris`)
- Maya Kundurthi (`/tutor/maya-kundurthi`)
- Siddarth Srinivas (`/tutor/siddarth-srinivas`)
- James Deng (`/tutor/james-deng`)
- Ria Saini (`/tutor/ria-saini`)
- Joshua Krupski (`/tutor/joshua-krupski`)
- Riyyan Naik (`/tutor/riyyan-naik`)
- Michelle Cong (`/tutor/michelle-cong`)
- ishrat chopra (`/tutor/ishrat-chopra`)
- Tim Mani (`/tutor/tim-mani`)
- Thomas Yu (`/tutor/thomas-yu`)
- Tony Chen (`/tutor/tony-chen`)
- Harrison Liu (`/tutor/harrison-liu`)
- Evan Abe Roney (`/tutor/evan-abe-roney`)
- Khusshi Randhawa (`/tutor/khusshi-randhawa`)
- Inesh Upadhyay (`/tutor/inesh-upadhyay`)
- Murphy Xi (`/tutor/murphy-xi`)
- Andy (`/tutor/andy`)
- Dinevmi Perera (`/tutor/dinevmi-perera`)
- Jasper William Straetemans (`/tutor/jasper-william-straetemans`)
- Amiethesh Senthilkumaran (`/tutor/amiethesh-senthilkumaran`)
- Julia Patanjali (`/tutor/julia-patanjali`)
- Nitali Thakur (`/tutor/nitali-thakur`)
- Zara Bracks (`/tutor/zara-bracks`)
- Annabelle Pearson (`/tutor/annabelle-pearson`)
- Tiffany Pham (`/tutor/tiffany-pham`)
- James Joseph (`/tutor/james-joseph`)
- Nina Cummins (`/tutor/nina-cummins`)
- Devesh Anand (`/tutor/devesh-anand`)
- Abigail Barfield (`/tutor/abigail-barfield`)
- Lydia Hsieh (`/tutor/lydia-hsieh`)
- Phillip Chung (`/tutor/phillip-chung`)
- Eve Wheeler (`/tutor/eve-wheeler`)
- Dheeraj Raj jain (`/tutor/dheeraj-raj-jain`)
- Jason Kim (`/tutor/jason-kim`)
- Desmond Ma (`/tutor/desmond-ma`)
- Shafayat Sui Hossain (`/tutor/shafayat-sui-hossain`)
- Mark Stephen Yan Baterina (`/tutor/mark-stephen-yan-baterina`)
- Kapish Patil (`/tutor/kapish-patil`)
- Juhi (`/tutor/juhi`)
- Daniel Seo (`/tutor/daniel-seo`)
- Saoirse Kiernan (`/tutor/saoirse-kiernan`)
- Thomas Somy (`/tutor/thomas-somy`)
- Stella Yousif (`/tutor/stella-yousif`)
- Kieran Chan (`/tutor/kieran-chan`)
- Advik Sakhare (`/tutor/advik-sakhare`)
- Rebecca Yao (`/tutor/rebecca-yao`)
- Adithya Nagaraj (`/tutor/adithya-nagaraj`)
- Daniel Pinto (`/tutor/daniel-pinto`)
- James Yang (`/tutor/james-yang`)
- Krisshiv Verma (`/tutor/krisshiv-verma`)
- Aizen Tam (`/tutor/aizen-tam`)
- Oliver Begg (`/tutor/oliver-begg`)
- Brendan De Silva (`/tutor/brendan-de-silva`)
- Jackson Chan (`/tutor/jackson-chan`)
- Abithan Vithuran Kumaravel (`/tutor/abithan-vithuran-kumaravel`)
- Nikki Yi (`/tutor/nikki-yi`)
- Max Thompson (`/tutor/max-thompson`)
- Danny Dong (`/tutor/danny-dong`)
- Hurshal Pawar (`/tutor/hurshal-pawar`)
- Nuha Ali (`/tutor/nuha-ali`)
- Avenesh Sivasubramaniam (`/tutor/avenesh-sivasubramaniam`)
- Peter Shan (`/tutor/peter-shan`)
- Jacob Skurnik (`/tutor/jacob-skurnik`)
- Saachi Brajkovic (`/tutor/saachi-brajkovic`)
- Thomas Cao (`/tutor/thomas-cao`)
- Zheng Weng (`/tutor/zheng-weng`)
- Kimberley Dawson (`/tutor/kimberley-dawson`)
- Nicky Wu (`/tutor/nicky-wu`)
- Andre Gregory (`/tutor/andre-gregory`)
- Ryan Dong (`/tutor/ryan-dong`)
- Zif Morris (`/tutor/zif-morris`)
- rebecca (`/tutor/rebecca`)
- Ali Shahmoradi (`/tutor/ali-shahmoradi`)
- Andersen Lau (`/tutor/andersen-lau`)
- Mhajor Gill (`/tutor/mhajor-gill`)
- Danielle Wan (`/tutor/danielle-wan`)
- Cecilia Luo (`/tutor/cecilia-luo`)
- Dylan Bui (`/tutor/dylan-bui`)
- Karl Doak (`/tutor/karl-doak`)
- Aristo Kirupal (`/tutor/aristo-kirupal`)
- Hannah Pandian (`/tutor/hannah-pandian`)
- Eric Chen (`/tutor/eric-chen`)
- Nina Chen (`/tutor/nina-chen`)
- john (`/tutor/john`)
- Lucas Woo (`/tutor/lucas-woo`)
- Ozier Sheikh (`/tutor/ozier-sheikh`)
- Saanvi Yerawar (`/tutor/saanvi-yerawar`)
- Shirley Ji (`/tutor/shirley-ji`)
- Chloe Lau (`/tutor/chloe-lau`)

## In-app only, email never confirmed (1)

- Ben McLean (`/tutor/ben-mclean`)
