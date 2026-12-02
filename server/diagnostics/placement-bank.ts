import type {levels} from './model.js';

type Level=typeof levels[number];
type Row=[prompt:string,answer:string,alternative:string,other:string];
const rows:Record<Level,Row[]>={
  A1:[
    ['¿De dónde eres? — ___ de Chile.','Soy','Estoy','Tengo'],
    ['Marta y yo ___ en la misma calle.','vivimos','viven','vivís'],
    ['En mi barrio ___ dos farmacias.','hay','son','están'],
    ['No como carne. ¿Tiene un plato con ___?','verduras','zapatos','ventanas'],
    ['Hoy es lunes. Mañana es ___.','martes','domingo','jueves'],
    ['Quiero comprar pan. Voy a la ___.','panadería','biblioteca','peluquería'],
    ['¿Cuánto ___ estas entradas?','cuestan','cuesta','costamos'],
    ['Mi hermana tiene dos hijos. Son mis ___.','sobrinos','abuelos','tíos'],
  ],
  A2:[
    ['Ayer Julia ___ a casa a las once.','llegó','llega','llegaron'],
    ['Este móvil es más barato ___ aquel.','que','de','como'],
    ['¿Puedes cerrar la ventana? ___ frío.','Hace','Hay','Es'],
    ['¿Dónde ___ las llaves? No las encuentro.','has dejado','ha dejadas','has dejar'],
    ['Al salir del metro, ___ a la izquierda.','gira','giras a','giraste'],
    ['El tren está en el andén y acaba de abrir las puertas. Ya podemos ___ a nuestro vagón.','subir','apear','descender desde'],
    ['Mi vecina no vive aquí: se ___ a otro barrio.','mudó','quedó','sentó'],
    ['Lucía, este libro es para ___.','ti','te','tú'],
  ],
  B1:[
    ['Te aviso cuando ___ el correo con la confirmación.','reciba','recibí','recibiré'],
    ['Quería llamar, pero me quedé ___ batería.','sin','por','hacia'],
    ['De pequeño, mi padre ___ a la escuela a pie todos los días.','iba','fue','irá'],
    ['Me alegra que ___ venir a la reunión de mañana.','puedas','puedes','podrás'],
    ['No conseguí entradas. Se ___ en diez minutos.','agotaron','alquilaron','estrenaron'],
    ['Es el compañero ___ me prestó la bicicleta.','que','donde','cuyo'],
    ['Salimos tarde y, ___, perdimos el primer tren.','por eso','sin embargo','en cambio'],
    ['Me costaba madrugar, pero con el tiempo me ___ a la nueva rutina de levantarme a las seis.','acostumbré','atreví','enteré'],
  ],
  B2:[
    ['Si lo hubiéramos sabido antes, ___ otra ruta.','habríamos elegido','elegiremos','hayamos elegido'],
    ['El acceso se permite siempre que el visitante ___ su acreditación.','muestre','mostrará','mostró'],
    ['El informe distingue la inversión inicial ___ los gastos de mantenimiento.','de','por','a'],
    ['La solución es viable, ___ requiere más personal del previsto.','si bien','a no ser que','siempre y cuando'],
    ['Pese a las numerosas quejas, el Ayuntamiento hizo caso ___ y mantuvo la medida.','omiso','fortuito','ajeno'],
    ['No era tan urgente como nos habían dado a ___.','entender','recibir','alcanzar'],
    ['De haber podido elegir, ¿por qué opción te ___ decantado?','habrías','habrías sido','habías estado'],
    ['La investigadora, ___ conclusiones han provocado debate, presentará los datos completos.','cuyas','a las que','de cuales'],
  ],
  C1:[
    ['Por más que se le ___ una explicación, se negó a aclarar lo ocurrido.','pidió','pedirá','pediste'],
    ['El reglamento no excluye esa posibilidad, pero la deja supeditada ___ se cumplan ciertos requisitos.','a que','con que','para que'],
    ['El mediador intentó ___ el desacuerdo sin imponer una solución.','encauzar','zancadillear','soslayarse'],
    ['El permiso es revocable en el supuesto de que se ___ un uso indebido.','detecte','detectó','detectará'],
    ['Hay que tomar esas cifras con ___: proceden de una muestra muy reducida.','cautela','desdén','premura'],
    ['Resulta significativo que el informe apenas ___ al problema de la financiación.','aluda','aludiendo','aludirá'],
    ['Huelga decir que ese acuerdo no ___ a quienes no lo firmaron.','vincula','escatima','incurre'],
    ['El principal reparo ___ propuesta es que no prevé cómo financiarla.','a la','por la','hasta la'],
  ],
  C2:[
    ['La aclaración fue hecha ___, como quien deja caer un detalle sin darle importancia.','de pasada','a sabiendas','a rajatabla'],
    ['___ de pacificar el debate, el comunicado echó más leña al fuego.','Lejos','A falta','A punto'],
    ['La aparente neutralidad del testimonio no permite ___ sus implicaciones políticas.','soslayar','dirimir','secundar'],
    ['No por ___ más veces deja el argumento de ser endeble.','repetirlo','que se repitió','haberlo de repitiendo'],
    ['El texto, ___ su brevedad, deja entrever discrepancias de fondo.','pese a','en aras de','so pretexto de'],
    ['La objeción no se dirige al fin perseguido, ___ a la idoneidad del medio elegido.','sino','sino que','si no'],
    ['Hubo que ___ durante semanas los pormenores de la cláusula para cerrar el acuerdo.','aquilatar','arrogar','colegirle'],
    ['Sus disculpas fueron tan ___ que ni siquiera quedó claro qué conducta lamentaba.','evasivas','taxativas','inequívocas'],
  ],
};

function buildQuestions(level:Level){
  return rows[level].map(([prompt,answer,alternative,other],index)=>{
    const correct=(index*2+level.charCodeAt(1)+level.charCodeAt(0))%3;
    const options=[alternative,other];
    options.splice(correct,0,answer);
    return {prompt,options,correct};
  });
}
export const placementBank={
  A1:buildQuestions('A1'),A2:buildQuestions('A2'),B1:buildQuestions('B1'),
  B2:buildQuestions('B2'),C1:buildQuestions('C1'),C2:buildQuestions('C2'),
};
