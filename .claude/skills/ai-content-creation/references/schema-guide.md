# Schema Guide

The DOCX always carries a Schema Recommendations block (wrapper H2 "Schema Recommendations",
one bullet per schema type with a short note on the key properties to fill). JSON-LD code is
produced only when the user asks for it or a client SOP requires it, and then as a separate
file next to the DOCX (Brand_Name_Content_Type_Primary_Keyword_schema.json or .txt), never
inside the DOCX body, so the content stays copy-paste clean.

Schema.org type names (FAQPage, WebPage, CollectionPage, AboutPage, ContactPage, ProfilePage)
are technical identifiers and are exempt from Rule C.

## Recommended types by content type

| Content type | Core types | Add when relevant |
|---|---|---|
| Service | Service, Organization (or industry subtype), BreadcrumbList, FAQPage | Offer, AggregateRating (real reviews only) |
| Location / service area | LocalBusiness or subtype (Plumber, Dentist, LegalService, AutoRepair, EntertainmentBusiness, LodgingBusiness), Service, BreadcrumbList, FAQPage | sameAs (GBP, social), geo, areaServed, openingHoursSpecification |
| Landing | WebPage, Service or Offer, Organization, FAQPage | Event for event campaigns |
| Homepage | Organization or LocalBusiness subtype, WebSite, FAQPage | sameAs, logo, contactPoint |
| About | AboutPage, Organization | founder, foundingDate, award, memberOf (verified only) |
| Contact | ContactPage, LocalBusiness | contactPoint, openingHoursSpecification |
| Team or practitioner bio | ProfilePage, Person (or Physician, Attorney) | alumniOf, memberOf, hasCredential (verified only) |
| Product | Product, Offer, BreadcrumbList, FAQPage | AggregateRating and Review (real only), MerchantReturnPolicy, OfferShippingDetails |
| Collection / category | CollectionPage, ItemList, BreadcrumbList, FAQPage | |
| Blog, cluster, comparison | BlogPosting or Article, BreadcrumbList, FAQPage, Organization (publisher) | Person (author) only if a real author is named; ItemList for listicles; HowTo for complete instructions |
| Pillar | Article, BreadcrumbList, FAQPage | |
| Case study | Article, Organization, FAQPage | |
| Press release | NewsArticle, Organization | |
| FAQ hub | FAQPage, BreadcrumbList | |
| Glossary | DefinedTerm or DefinedTermSet, Article | |
| GMB, GBP, social, meta-only | none | |

Industry subtypes to prefer: Healthcare MedicalClinic, MedicalOrganization, Physician, Dentist;
Legal LegalService, Attorney; Home services HomeAndConstructionBusiness, Plumber, HVACBusiness,
Electrician, RoofingContractor; Education EducationalOrganization, Course; Hospitality
LodgingBusiness, VacationRental; Recreation EntertainmentBusiness, SportsActivityLocation;
Automotive AutoRepair, AutoDealer; eCommerce OnlineStore (Organization subtype).

Corrections from the previous version: "FAQ" is written FAQPage; "Author" is not a type (use
Person as the author property); "SameAs" is a property (sameAs), not a type.

## JSON-LD rules (when requested)

- Use only verified facts: name, URL, logo, address, telephone, prices, ratings must come from project files or the live site.
- The telephone and email values appear only inside the separate JSON-LD file. In the DOCX Schema
  Recommendations block, name the property ("telephone: the verified main number") but never write
  the digits or the address (Rule Q).
- Never add AggregateRating or Review unless real reviews are shown on that URL.
- FAQPage mainEntity must match the FAQ questions and answers in the content exactly.
- Use one @graph per URL with @id references (Organization, WebSite, WebPage, BreadcrumbList).
- URLs inside JSON-LD come from the approved URL list only.
- Validate the JSON (parse it with code) before delivery and recommend testing with the Schema Markup Validator and Google's Rich Results Test.
- Note: Google shows FAQ rich results mainly for authoritative government and health sites, but FAQPage markup still helps AI systems parse the content.
