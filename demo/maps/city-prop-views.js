/* Fixed south camera; side-facing sign plates turn 10 degrees around the vertical axis toward south. */
(function(){
 const assets={
  "bus-shelter-view-0": {
    "file": "native/bus-shelter-view-0.png",
    "width": 1397,
    "height": 880,
    "category": "prop",
    "physicalMetres": [
      3.2,
      2.015748031496063
    ],
    "footprint": [
      0.5333333333333333,
      0.3359580052493438
    ],
    "baseProp": "bus-shelter",
    "yaw": 0,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.24949402898131118
    ],
    "groundMetres": [
      3.2,
      1.6
    ]
  },
  "bus-shelter-view-90": {
    "file": "native/bus-shelter-view-90.png",
    "width": 526,
    "height": 1246,
    "category": "prop",
    "physicalMetres": [
      1.5320110433735805,
      3.629060380310801
    ],
    "footprint": [
      0.25533517389559673,
      0.6048433967184669
    ],
    "baseProp": "bus-shelter",
    "yaw": 90,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.24949402898131118
    ],
    "groundMetres": [
      3.2,
      1.6
    ]
  },
  "bus-shelter-view-180": {
    "file": "native/bus-shelter-view-180.png",
    "width": 1401,
    "height": 830,
    "category": "prop",
    "physicalMetres": [
      3.2,
      1.8957887223411851
    ],
    "footprint": [
      0.5333333333333333,
      0.3159647870568642
    ],
    "baseProp": "bus-shelter",
    "yaw": 180,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.24949402898131118
    ],
    "groundMetres": [
      3.2,
      1.6
    ]
  },
  "bus-shelter-view-270": {
    "file": "native/bus-shelter-view-270.png",
    "width": 574,
    "height": 1336,
    "category": "prop",
    "physicalMetres": [
      1.5591921095047903,
      3.629060380310801
    ],
    "footprint": [
      0.2598653515841317,
      0.6048433967184669
    ],
    "baseProp": "bus-shelter",
    "yaw": 270,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.24949402898131118
    ],
    "groundMetres": [
      3.2,
      1.6
    ]
  },
  "lot-parked-car-view-0": {
    "file": "native/lot-parked-car-view-0.png",
    "width": 774,
    "height": 1487,
    "category": "lot-prop",
    "physicalMetres": [
      2.300704568597764,
      4.420087459308624
    ],
    "footprint": [
      0.3834507614329607,
      0.7366812432181039
    ],
    "baseProp": "lot-parked-car",
    "yaw": 0,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.1559337681133195
    ],
    "groundMetres": [
      1.8,
      4.2
    ]
  },
  "lot-parked-car-view-90": {
    "file": "native/lot-parked-car-view-90.png",
    "width": 1580,
    "height": 708,
    "category": "lot-prop",
    "physicalMetres": [
      4.2,
      1.8820253164556962
    ],
    "footprint": [
      0.7000000000000001,
      0.31367088607594934
    ],
    "baseProp": "lot-parked-car",
    "yaw": 90,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.1559337681133195
    ],
    "groundMetres": [
      1.8,
      4.2
    ]
  },
  "lot-parked-car-view-180": {
    "file": "native/lot-parked-car-view-180.png",
    "width": 785,
    "height": 1461,
    "category": "lot-prop",
    "physicalMetres": [
      2.3749272111959407,
      4.420087459308624
    ],
    "footprint": [
      0.3958212018659901,
      0.7366812432181039
    ],
    "baseProp": "lot-parked-car",
    "yaw": 180,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.1559337681133195
    ],
    "groundMetres": [
      1.8,
      4.2
    ]
  },
  "lot-parked-car-view-270": {
    "file": "native/lot-parked-car-view-270.png",
    "width": 1673,
    "height": 727,
    "category": "lot-prop",
    "physicalMetres": [
      4.2,
      1.8251046025104602
    ],
    "footprint": [
      0.7000000000000001,
      0.30418410041841004
    ],
    "baseProp": "lot-parked-car",
    "yaw": 270,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.1559337681133195
    ],
    "groundMetres": [
      1.8,
      4.2
    ]
  },
  "lot-service-van-view-0": {
    "file": "native/lot-service-van-view-0.png",
    "width": 744,
    "height": 1454,
    "category": "lot-prop",
    "physicalMetres": [
      2.6045836849247253,
      5.090140696076009
    ],
    "footprint": [
      0.4340972808207875,
      0.8483567826793349
    ],
    "baseProp": "lot-service-van",
    "yaw": 0,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.19751610627687133
    ],
    "groundMetres": [
      2,
      4.8
    ]
  },
  "lot-service-van-view-90": {
    "file": "native/lot-service-van-view-90.png",
    "width": 1761,
    "height": 735,
    "category": "lot-prop",
    "physicalMetres": [
      4.8,
      2.0034071550255534
    ],
    "footprint": [
      0.7999999999999999,
      0.3339011925042589
    ],
    "baseProp": "lot-service-van",
    "yaw": 90,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.19751610627687133
    ],
    "groundMetres": [
      2,
      4.8
    ]
  },
  "lot-service-van-view-180": {
    "file": "native/lot-service-van-view-180.png",
    "width": 721,
    "height": 1374,
    "category": "lot-prop",
    "physicalMetres": [
      2.6710272502698706,
      5.090140696076009
    ],
    "footprint": [
      0.44517120837831176,
      0.8483567826793349
    ],
    "baseProp": "lot-service-van",
    "yaw": 180,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.19751610627687133
    ],
    "groundMetres": [
      2,
      4.8
    ]
  },
  "lot-service-van-view-270": {
    "file": "native/lot-service-van-view-270.png",
    "width": 1840,
    "height": 775,
    "category": "lot-prop",
    "physicalMetres": [
      4.8,
      2.0217391304347823
    ],
    "footprint": [
      0.7999999999999999,
      0.3369565217391304
    ],
    "baseProp": "lot-service-van",
    "yaw": 270,
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.19751610627687133
    ],
    "groundMetres": [
      2,
      4.8
    ]
  },
  "utility-box": {
    "file": "native/utility-box-camera.png",
    "width": 1120,
    "height": 823,
    "category": "prop",
    "physicalMetres": [
      1.2,
      0.8817857142857142
    ],
    "footprint": [
      0.19999999999999998,
      0.1469642857142857
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.11435142994976763
    ]
  },
  "hydrant": {
    "file": "native/hydrant-upright.png",
    "width": 417,
    "height": 338,
    "category": "prop",
    "physicalMetres": [
      0.4893887530562347,
      0.39667481662591686
    ],
    "footprint": [
      0.08156479217603911,
      0.06611246943765281
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.06019614845745997
    ]
  },
  "trash-bin": {
    "file": "native/trash-bin-upright.png",
    "width": 452,
    "height": 552,
    "category": "prop",
    "physicalMetres": [
      0.5700900900900902,
      0.6962162162162163
    ],
    "footprint": [
      0.09501501501501503,
      0.11603603603603606
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.11126369612856098
    ]
  },
  "mailbox": {
    "file": "native/mailbox-upright.png",
    "width": 526,
    "height": 456,
    "category": "prop",
    "physicalMetres": [
      0.64988416988417,
      0.5633976833976835
    ],
    "footprint": [
      0.10831402831402832,
      0.09389961389961392
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.0798485880838822
    ]
  },
  "hvac": {
    "file": "native/hvac-camera.png",
    "width": 1384,
    "height": 867,
    "category": "prop",
    "physicalMetres": [
      1.3,
      0.8143786127167632
    ],
    "footprint": [
      0.21666666666666667,
      0.1357297687861272
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.035
    ]
  },
  "bench-view-0": {
    "file": "native/bench-view-0.png",
    "width": 1471,
    "height": 683,
    "category": "prop",
    "physicalMetres": [
      1.8,
      0.8357579877634264
    ],
    "footprint": [
      0.3,
      0.13929299796057107
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.07
    ],
    "yaw": 0,
    "prop": "bench"
  },
  "bench-view-90": {
    "file": "native/bench-view-90.png",
    "width": 489,
    "height": 1188,
    "category": "prop",
    "physicalMetres": [
      0.740909090909091,
      1.8
    ],
    "footprint": [
      0.12348484848484849,
      0.3
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.07
    ],
    "yaw": 90,
    "prop": "bench"
  },
  "bench-view-180": {
    "file": "native/bench-view-180.png",
    "width": 1614,
    "height": 638,
    "category": "prop",
    "physicalMetres": [
      1.8,
      0.7115241635687732
    ],
    "footprint": [
      0.3,
      0.11858736059479554
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.07
    ],
    "yaw": 180,
    "prop": "bench"
  },
  "bench-view-270": {
    "file": "native/bench-view-270.png",
    "width": 557,
    "height": 1286,
    "category": "prop",
    "physicalMetres": [
      0.7796267496111975,
      1.8
    ],
    "footprint": [
      0.12993779160186625,
      0.3
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.07
    ],
    "yaw": 270,
    "prop": "bench"
  },
  "street-lamp-view-0": {
    "file": "native/street-lamp-view-0.png",
    "width": 520,
    "height": 467,
    "category": "prop",
    "physicalMetres": [
      1.67578125,
      1.50498046875
    ],
    "footprint": [
      0.279296875,
      0.25083007812499997
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      -0.6550000000000001,
      -0.5743026035663079
    ],
    "yaw": 0,
    "prop": "street-lamp",
    "projection": {
      "mastHeightMetres": 5,
      "armLengthMetres": 1.2,
      "headDiameterMetres": 0.56,
      "poleDiameterMetres": 0.12
    }
  },
  "street-lamp-view-90": {
    "file": "native/street-lamp-view-90.png",
    "width": 191,
    "height": 832,
    "category": "prop",
    "physicalMetres": [
      0.5844808743169401,
      2.546010928961749
    ],
    "footprint": [
      0.09741347905282334,
      0.4243351548269582
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -1.1032438201961936
    ],
    "yaw": 90,
    "prop": "street-lamp",
    "projection": {
      "mastHeightMetres": 5,
      "armLengthMetres": 1.2,
      "headDiameterMetres": 0.56,
      "poleDiameterMetres": 0.12
    }
  },
  "street-lamp-view-180": {
    "file": "native/street-lamp-view-180.png",
    "width": 519,
    "height": 472,
    "category": "prop",
    "physicalMetres": [
      1.6758317025440312,
      1.5240704500978473
    ],
    "footprint": [
      0.27930528375733854,
      0.2540117416829745
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0.655,
      -0.5816947457633187
    ],
    "yaw": 180,
    "prop": "street-lamp",
    "projection": {
      "mastHeightMetres": 5,
      "armLengthMetres": 1.2,
      "headDiameterMetres": 0.56,
      "poleDiameterMetres": 0.12
    }
  },
  "street-lamp-view-270": {
    "file": "native/street-lamp-view-270.png",
    "width": 208,
    "height": 507,
    "category": "prop",
    "physicalMetres": [
      0.5823999999999999,
      1.4195999999999998
    ],
    "footprint": [
      0.09706666666666665,
      0.23659999999999995
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      1.193711796076968e-16,
      -0.31328583956383876
    ],
    "yaw": 270,
    "prop": "street-lamp",
    "projection": {
      "mastHeightMetres": 5,
      "armLengthMetres": 1.2,
      "headDiameterMetres": 0.56,
      "poleDiameterMetres": 0.12
    }
  },
  "sign-yield-view-0": {
    "file": "native/sign-yield-view-0.png",
    "width": 726,
    "height": 680,
    "category": "prop",
    "physicalMetres": [
      0.7591343475466038,
      0.7110349260767088
    ],
    "footprint": [
      0.1265223912577673,
      0.1185058210127848
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.27719228688187225
    ],
    "yaw": 0,
    "prop": "sign-yield",
    "face": "front"
  },
  "sign-yield-view-90": {
    "file": "native/sign-yield-view-90.png",
    "width": 142,
    "height": 805,
    "category": "prop",
    "physicalMetres": [
      0.17679760640864783,
      1.002268120837757
    ],
    "footprint": [
      0.029466267734774638,
      0.16704468680629284
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.42846153846153834
    ],
    "yaw": 90,
    "prop": "sign-yield",
    "face": "side-readable",
    "readabilityTurnDegrees": 10,
    "rotationAxis": "vertical",
    "platePitchDegrees": 0,
    "plateThicknessMetres": 0.024,
    "renderedYawDegrees": 80
  },
  "sign-yield-view-180": {
    "file": "native/sign-yield-view-180.png",
    "width": 612,
    "height": 532,
    "category": "prop",
    "physicalMetres": [
      0.7607131940906775,
      0.6612735608762099
    ],
    "footprint": [
      0.12678553234844625,
      0.11021226014603498
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.25693937361572794
    ],
    "yaw": 180,
    "prop": "sign-yield",
    "face": "back"
  },
  "sign-yield-view-270": {
    "file": "native/sign-yield-view-270.png",
    "width": 137,
    "height": 797,
    "category": "prop",
    "physicalMetres": [
      0.17230184264404796,
      1.0023691137759578
    ],
    "footprint": [
      0.028716973774007993,
      0.16706151896265964
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.4284615384615384
    ],
    "yaw": 270,
    "prop": "sign-yield",
    "face": "side-readable",
    "readabilityTurnDegrees": 10,
    "rotationAxis": "vertical",
    "platePitchDegrees": 0,
    "plateThicknessMetres": 0.024,
    "renderedYawDegrees": 280
  },
  "sign-parking-view-0": {
    "file": "native/sign-parking-view-0.png",
    "width": 489,
    "height": 567,
    "category": "prop",
    "physicalMetres": [
      0.550545338237646,
      0.6383623860546938
    ],
    "footprint": [
      0.09175755637294099,
      0.10639373100911563
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.2482709383428808
    ],
    "yaw": 0,
    "prop": "sign-parking",
    "face": "front"
  },
  "sign-parking-view-90": {
    "file": "native/sign-parking-view-90.png",
    "width": 120,
    "height": 720,
    "category": "prop",
    "physicalMetres": [
      0.15012964563526363,
      0.9007778738115817
    ],
    "footprint": [
      0.02502160760587727,
      0.15012964563526363
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.3776923076923077
    ],
    "yaw": 90,
    "prop": "sign-parking",
    "face": "side-readable",
    "readabilityTurnDegrees": 10,
    "rotationAxis": "vertical",
    "platePitchDegrees": 0,
    "plateThicknessMetres": 0.024,
    "renderedYawDegrees": 80
  },
  "sign-parking-view-180": {
    "file": "native/sign-parking-view-180.png",
    "width": 447,
    "height": 525,
    "category": "prop",
    "physicalMetres": [
      0.5514070439810759,
      0.6476257227965656
    ],
    "footprint": [
      0.09190117399684598,
      0.10793762046609427
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.25158525081109107
    ],
    "yaw": 180,
    "prop": "sign-parking",
    "face": "back"
  },
  "sign-parking-view-270": {
    "file": "native/sign-parking-view-270.png",
    "width": 125,
    "height": 720,
    "category": "prop",
    "physicalMetres": [
      0.15638504753673294,
      0.9007778738115817
    ],
    "footprint": [
      0.02606417458945549,
      0.15012964563526363
    ],
    "camera": "near-overhead-south",
    "cameraElevation": 78,
    "perspective": "fixed-near-overhead-south-visible-side",
    "anchor": [
      0.5,
      0.5
    ],
    "groundOffsetMetres": [
      0,
      -0.3776923076923077
    ],
    "yaw": 270,
    "prop": "sign-parking",
    "face": "side-readable",
    "readabilityTurnDegrees": 10,
    "rotationAxis": "vertical",
    "platePitchDegrees": 0,
    "plateThicknessMetres": 0.024,
    "renderedYawDegrees": 280
  }
};
 window.cityPropViewAssets=assets;
 const directional=new Set(['bus-shelter','lot-parked-car','lot-service-van','bench','street-lamp','sign-yield','sign-parking']);
 // These images contain top surfaces/caps only. Their orientation follows the ground.
 const planar=new Set(['hedge','lot-fence-wood','lot-fence-metal','signal-red','signal-amber','signal-green']);
 window.cityPropCameraPolicy={camera:'near-overhead-south',elevation:78,directional:[...directional],planar:[...planar],default:'fixed'};
 window.cityPropView=function(id,angle=0){
  let asset=id,rotation=planar.has(id)?angle:0;
  if(directional.has(id)){
   // The shelter placement angle originally assumed a north-facing opening.
   const yaw=((Math.round((angle+(id==='bus-shelter'?180:0))/90)*90)%360+360)%360;
   asset=id+'-view-'+yaw;rotation=0;
  }
  const e=assets[asset],s=e?{w:e.physicalMetres[0]/6,h:e.physicalMetres[1]/6}:window.cityPropSize(id);
  return {asset,heading:angle,angle:rotation,w:s.w,h:s.h,offsetX:e?e.groundOffsetMetres[0]/6:0,offsetY:e?e.groundOffsetMetres[1]/6:0,mode:directional.has(id)?'directional':planar.has(id)?'planar':'fixed'};
 };
})();
