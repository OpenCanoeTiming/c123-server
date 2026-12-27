# Canoe123 XML Format

This document describes the XML export format from Canoe123 (Siwidata) that C123 Server reads.

> **Complete documentation:** the private repository c123-protocol-docs holds the exhaustive XML format description (maintainers only).

---

## Overview

Canoe123 exports race data to an XML file that is continuously updated during the competition. C123 Server monitors this file and merges it with the live TCP feed into the model it serves to its clients; what a client reads is the on-site contract, [CONTRACTS.md](arch/CONTRACTS.md) section 7.

**Namespace:** `http://siwidata.com/Canoe123/Data.xsd`

---

## Main Sections

| Section | Description |
|---------|-------------|
| `Events` | Competition metadata (title, location, dates) |
| `Participants` | Competitors and teams |
| `Classes` | Race categories |
| `Schedule` | Race schedule |
| `Results` | Race results |
| `CourseData` | Course configuration (gates) |

---

## XML Structure Examples

### Root Element

```xml
<?xml version="1.0" standalone="yes"?>
<Canoe123Data xmlns="http://siwidata.com/Canoe123/Data.xsd">
  <Events>...</Events>
  <Participants>...</Participants>
  <Classes>...</Classes>
  <Schedule>...</Schedule>
  <Results>...</Results>
</Canoe123Data>
```

### Events (Competition Metadata)

```xml
<Events>
  <EventId>CZE2.2024062500</EventId>
  <MainTitle>Czech Canoe Slalom Cup</MainTitle>
  <SubTitle>Race 1</SubTitle>
  <Location>Prague</Location>
  <Facility>Troja Whitewater Course</Facility>
  <StartDate>2024-06-25T08:00:00+02:00</StartDate>
  <EndDate>2024-06-27T18:00:00+02:00</EndDate>
  <CanoeDiscipline>Slalom</CanoeDiscipline>
  <TimeMode>Points100</TimeMode>
</Events>
```

### Participants (Competitors)

```xml
<Participants>
  <Id>60070.C1M.ZS</Id>
  <ClassId>C1M-ZS</ClassId>
  <EventBib>1</EventBib>
  <ICFId>60070</ICFId>
  <FamilyName>NOVAK</FamilyName>
  <GivenName>Jan</GivenName>
  <NOC>CZE</NOC>
  <Club>TJ Slavia Praha</Club>
  <Year>2010</Year>
  <CatId>ZS</CatId>
  <IsTeam>false</IsTeam>
</Participants>
```

C2 crews carry a second paddler in `FamilyName2` / `GivenName2` / `ICFId2`;
teams set `IsTeam` to `true` and reference their members in `Member1`-`Member3`.

### Classes (Race Categories)

```xml
<Classes>
  <ClassId>K1M-ZS</ClassId>
  <Class>K1 Senior Men</Class>
  <LongTitle>Kayak Senior Men</LongTitle>
  <Categories>
    <CatId>ZS</CatId>
    <ClassId>K1M-ZS</ClassId>
    <Category>Seniors</Category>
    <FirstYear>1990</FirstYear>
    <LastYear>2006</LastYear>
  </Categories>
</Classes>
```

### Schedule (Race Runs)

```xml
<Schedule>
  <RaceId>K1M-ZS_BR1_25</RaceId>
  <RaceOrder>10</RaceOrder>
  <StartTime>2024-06-25T13:30:00+02:00</StartTime>
  <Time>13:30:00</Time>
  <ClassId>K1M-ZS</ClassId>
  <DisId>BR1</DisId>
  <FirstBib>1</FirstBib>
  <StartInterval>1:00</StartInterval>
  <JuryNr>1</JuryNr>
  <CourseNr>1</CourseNr>
  <RaceStatus>5</RaceStatus>
</Schedule>
```

An optional `CustomTitle` carries a display name such as
`K1m - short track - 1st run`; there are no separate `MainTitle` / `SubTitle`
elements at schedule level.

**RaceStatus Values:**
| Value | Meaning |
|-------|---------|
| `0` | Not started |
| `3` | Running |
| `4` | Finished, results not yet official |
| `5` | Finished |

Values `0`, `3`, `4` and `5` all occur in the reference samples. Treat any
other value as unknown rather than assuming the list is exhaustive.

**DisId (Run Type):**
| Type | Description |
|------|-------------|
| `BR1` | Best Run - 1st Run |
| `BR2` | Best Run - 2nd Run |
| `TSR` | Team Single Run |
| `SR` | Single Run |
| `XT` / `X4` / `XS` / `XF` / `XER` | Kayak cross phases (time trial, heats, semi, final, elimination) |

`FIN`, `SEM` and `QUA` exist in Canoe123 for international formats but do not
appear in any sample we hold.

### Results

```xml
<Results>
  <RaceId>K1M_ST_BR1_6</RaceId>
  <Id>12054.K1M_ST</Id>
  <StartOrder>1</StartOrder>
  <Bib>   1</Bib>
  <Status />
  <dtStart>08:30:10.780</dtStart>
  <dtFinish>08:31:27.770</dtFinish>
  <Time>76990</Time>
  <Gates>  0  0  0  0  0  0  0  0  0  0  0  0  0  0  0  0  0  0  0  0  0  0  0  2</Gates>
  <Pen>2</Pen>
  <Total>78990</Total>
  <Rnk>1</Rnk>
</Results>
```

**Time Values:** Run times are in milliseconds (76990 = 76.99 seconds).
- `Time`: Run time without penalties
- `Total`: Run time + penalty seconds, i.e. `Time + Pen × 1000`
- `Pen`: Total penalty in whole seconds (each gate touch = 2s, miss = 50s)

The rank element is `Rnk`, not `Rank`. BR2 rows additionally carry the first
run under the `Prev*` elements (`PrevTime`, `PrevTotal`, `PrevPen`, ...).

**Gates Format:** Fixed-width fields, three characters per gate, right-aligned
and space-padded — *not* comma-separated. A course with 24 gates yields a
72-character string, which is the reliable way to count gates:
- `0` = Clean
- `2` = Touch (2 second penalty)
- `50` = Miss (50 second penalty)

**Status Values:** A string, not a number. Empty (`<Status />`) for a valid run:

| Value | Meaning |
|-------|---------|
| *(empty)* | Finished, valid run |
| `DNS` | Did Not Start |
| `DNF` | Did Not Finish |
| `DSQ` | Disqualified |
| `RAL` | Rallied / re-run (seen in the 2024 LODM sample) |

This list is what occurs in the reference samples; treat unknown values as
invalid rather than assuming completeness.

---

## BR1/BR2 (Best Run Format)

Czech races typically use "Best Run" format where competitors have two runs and their better result counts.

**Race ID Pattern:** `{ClassId}_{DisId}_{DayOfMonth}`
- Example: `K1M_ST_BR1_6` = class `K1M_ST`, 1st run, 6th day of the month
- Example: `K1M-ZS_BR1_25` = class `K1M-ZS`, 1st run, 25th day of the month

The trailing number is the day of month, not a gate count: in
`xboardtest02_jarni_v1.xml` race `K1M_ST_BR1_6` starts `2024-04-06`, and in
`2024-LODM-fin.xml` race `K1M-ZS_BR1_25` starts `2024-06-25`. Do not parse it
for anything else — use the `Gates` field width to count gates.

How the server pairs a second run with its first: [DERIVATIONS.md](arch/DERIVATIONS.md) section 11.4.

---

## Sample Files

The two sample files every example and value list in this document was checked against, `xboardtest02_jarni_v1.xml` (test data with multiple categories) and `2024-LODM-fin.xml` (a real competition, including kayak cross and teams), are kept in the private c123-protocol-docs repository.

---

## See Also

- [CONTRACTS.md](arch/CONTRACTS.md) - what a client reads and writes (section 7)
- [DERIVATIONS.md](arch/DERIVATIONS.md) - how the server maps Canoe123 data into the contract
