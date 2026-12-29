/**
 * The letters a turn can ask for, picked by how many everyday words contain them
 * (counted over the 8,000 most common English words in the dictionary, not the obscure ones).
 */
const list = (s: string): readonly string[] => s.trim().split(/\s+/);

/** In at least 120 common words: nobody is stuck on these. */
export const EASY = list(`
  ab ac ad ag ai al am an ap ar as at ate ati be bl ca ce ch ci ck co com con ct cti de di ea ec ect ed ee el em
  en ent er ers es et ex fi ge gr ha he hi ho ia ic id ie ig il im in ing io ion ir is it iv ive ke la le li ll
  lo ly ma me men mi mo mp na nc nce nd ne ng ni ns nt ol om on ons oo op or os ot ou pa pe pl po pr pro ra re
  res ri ro rs rt ry se sh si so sp ss st su ta te ted ter th ti tin tio to tr tra ts tu ty ul un ur us ut ve vi
`);

/** In 35 to 119 common words: they take a moment of thought. */
export const HARD = list(`
  abl acc ace ach ack act ade af age ail ain ak ali all als ame anc and ang ans ant app ard are ari arr art ary
  ase ast ato att au av ay ba bi bil ble bo br bs bu cal car cat cc cen ces cha che chi cia cl col cor cou cr
  cre da den der des din dis do dr ds du duc ead ear eas eat eci eco edi ef eg ele eli ell ely eme enc end ene
  ens ep era ere eri ert erv ess est ete ev eve ew exp fa fe fer ff fic fin fl fo for fr ga gen ger ges gh ght
  gi gin gn go gra gs gu han har hea her hin ht hu ial ib ica ice ici ide ien ies if ifi igh ile ili ill ina inc
  ind ine ini ins int ip ire ise ish isi ist ite iti ity iz ki kin ks lan lar lat ld lea lec les lic lin lit lle
  lly log ls lt lu man mar mat mb mer min mm mpl ms mu nal nat nde ndi nds ned ner nes nf nge ngs nin nit nk nn
  no nsi nst nta nte nti ntr nts nu nv oa ob oc od of og oi ok oll olo ome omm omp ona one ont ope ord ore ori
  orm ors ort ose oun our ous out ov ove ow par pec pen per ph pi pla ple pli por pos pp pre pri ps pt pu qu rac
  rai ral ran rap rat rc rd rea rec red ree ref rel rem ren rep rg ric rie rin rit rk rm rn rou rr rti ru rv sa
  sc sed sen ser ses shi sho sin sio sit spe sse ssi sta ste sti sto str sur tai tal tan tat ten tes the tic tie
  tiv tl tor tre tri tro tt tte tur ua ual ub uc uct ud ue ug ui um und unt up ure ust uti va ven ver ves vo wa
  war we wi wo wor xp ye ys ze
`);
