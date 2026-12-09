const form=document.getElementById('bookingForm');
const money=n=>'₱'+Number(n).toLocaleString('en-PH');
function updateSummary(){
 const selected=document.querySelector('input[name="package"]:checked');
 document.getElementById('sumPackage').textContent=selected.value;
 document.getElementById('sumPrice').textContent=money(selected.dataset.price);
 document.getElementById('sumPax').textContent=document.getElementById('pax').value;
 document.getElementById('sumIn').textContent=document.getElementById('checkin').value||'Not selected';
 document.getElementById('sumOut').textContent=document.getElementById('checkout').value||'Not selected';
}
document.querySelectorAll('input[name="package"],#pax,#checkin,#checkout').forEach(el=>el.addEventListener('change',updateSummary));
const today=new Date(); const localToday=new Date(today.getTime()-today.getTimezoneOffset()*60000).toISOString().slice(0,10);
document.getElementById('checkin').min=localToday;
document.getElementById('checkin').addEventListener('change',()=>{
 const ci=document.getElementById('checkin').value;
 document.getElementById('checkout').min=ci||localToday;
 if(document.getElementById('checkout').value && document.getElementById('checkout').value<ci) document.getElementById('checkout').value='';
 updateSummary();
});
form.addEventListener('submit',e=>{
 e.preventDefault();
 const data=new FormData(form);
 const ci=data.get('checkin'),co=data.get('checkout');
 if(co<=ci){alert('Check-out date must be later than check-in date.');return;}
 const pkg=document.querySelector('input[name="package"]:checked');
 const message=[
  'LUXEINN STAYCATION - BOOKING REQUEST',
  'Name: '+data.get('guest'),
  'Contact: '+data.get('contact'),
  'Email: '+(data.get('email')||'Not provided'),
  'Check-in: '+ci,'Check-out: '+co,
  'Package: '+pkg.value,'Guests: '+data.get('pax'),
  'Estimated price: '+money(pkg.dataset.price),
  'Special requests: '+(data.get('requests')||'None'),
  '',
  'Please confirm availability and booking details.'
 ].join('\n');
 const w=window.open('','_blank');
 if(w){w.document.write('<pre style="white-space:pre-wrap;font:16px Arial;padding:20px"></pre>');w.document.querySelector('pre').textContent=message;}
 alert('Your booking request summary has been created. Copy it and send it to @luxeinn_ph to check availability. This page does not confirm a reservation.');
});
updateSummary();